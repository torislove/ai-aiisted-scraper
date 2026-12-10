"""
windows-cluster/llm_trainer.py
LLM #2: Serverless Local Vector Store (Numpy Sharded Vectors on SSD + Ollama Embeddings /
Deterministic Semantic Projection) + Continuous Clean JSONL Fine-Tuning Dataset Builder + RAG Q&A.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np

from db import ClusterDB


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
VECTOR_DIM = 256


def compute_lead_quality(lead: Dict[str, Any]) -> float:
    score = 0.25
    if str(lead.get("phone") or "").strip():
        score += 0.30
    if str(lead.get("website") or "").strip():
        score += 0.20
    if str(lead.get("email") or "").strip():
        score += 0.15
    if str(lead.get("address") or "").strip():
        score += 0.10
    return round(min(1.0, score), 2)


def _lead_to_doc(lead: Dict[str, Any]) -> str:
    return (
        f"[{lead.get('country', 'IN')} | {lead.get('state', '')} | {lead.get('zone', '')} | {lead.get('category', '')}] "
        f"{lead.get('name', '')} · Phone: {lead.get('phone', '-') or '-'} · "
        f"Email: {lead.get('email', '-') or '-'} · Site: {lead.get('website', '-') or '-'} · "
        f"Addr: {lead.get('address', '')}"
    ).strip()


def _fast_semantic_embed(text: str, dim: int = VECTOR_DIM) -> np.ndarray:
    """Zero-dependency, fast CPU-cool L2-normalized character+word trigram semantic vector."""
    vec = np.zeros(dim, dtype=np.float32)
    clean = re.sub(r"\s+", " ", str(text or "").lower()).strip()
    if not clean:
        return vec
    tokens = re.findall(r"[a-z0-9@._+]{2,}", clean)
    grams: List[str] = list(tokens)
    for t in tokens:
        if len(t) >= 4:
            for i in range(len(t) - 2):
                grams.append(t[i : i + 3])
    for g in grams:
        h = hashlib.blake2b(g.encode("utf-8"), digest_size=4).digest()
        idx = int.from_bytes(h, "little") % dim
        sign = 1.0 if (h[0] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec /= norm
    return vec


class LocalVectorTrainer:
    """Persistent vector store on SSD + RAG Q&A + JSONL instruction trainer."""

    def __init__(self, db: ClusterDB, store_dir: str | Path, train_dir: str | Path):
        self.db = db
        self.store_dir = Path(store_dir)
        self.train_dir = Path(train_dir)
        self.store_dir.mkdir(parents=True, exist_ok=True)
        self.train_dir.mkdir(parents=True, exist_ok=True)
        self.vec_path = self.store_dir / "vectors.npy"
        self.meta_path = self.store_dir / "meta.jsonl"
        self.jsonl_path = self.train_dir / "leads_train.jsonl"
        self.seen_ids: set[str] = set()
        self.metas: List[Dict[str, Any]] = []
        self.vectors: Optional[np.ndarray] = None
        self.last_trained_count = 0
        self._load_existing()

    def _load_existing(self) -> None:
        if self.meta_path.exists():
            try:
                for line in self.meta_path.read_text(encoding="utf-8").splitlines():
                    if not line.strip():
                        continue
                    m = json.loads(line)
                    self.metas.append(m)
                    self.seen_ids.add(str(m.get("id") or ""))
            except Exception:
                self.metas.clear()
                self.seen_ids.clear()
        if self.vec_path.exists():
            try:
                arr = np.load(self.vec_path)
                if arr.ndim == 2:
                    self.vectors = arr.astype(np.float32)
            except Exception:
                self.vectors = None
        for dmeta in sorted(self.store_dir.glob("meta_delta_*.jsonl")):
            for line in dmeta.read_text(encoding="utf-8", errors="ignore").splitlines():
                if not line.strip():
                    continue
                try:
                    m = json.loads(line)
                    self.metas.append(m)
                    self.seen_ids.add(str(m.get("id") or ""))
                except Exception:
                    continue
        delta_vecs: List[np.ndarray] = []
        for dvp in sorted(self.store_dir.glob("vectors_delta_*.npy")):
            try:
                da = np.load(dvp)
                if da.ndim == 2:
                    delta_vecs.append(da.astype(np.float32))
            except Exception:
                continue
        if delta_vecs:
            base_list = [self.vectors] if self.vectors is not None else []
            self.vectors = np.vstack([*base_list, *delta_vecs]).astype(np.float32)
        if self.vectors is not None and len(self.vectors) != len(self.metas):
            min_n = min(len(self.vectors), len(self.metas))
            self.vectors = self.vectors[:min_n]
            self.metas = self.metas[:min_n]
        if self.jsonl_path.exists():
            try:
                self.last_trained_count = sum(1 for _ in self.jsonl_path.open("r", encoding="utf-8"))
            except Exception:
                pass

    async def _embed_texts(self, texts: List[str]) -> np.ndarray:
        ollama_embed = os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text").strip()
        if ollama_embed and ollama_embed != "local_fast":
            try:
                async with httpx.AsyncClient(timeout=4.0) as client:
                    r = await client.post(
                        f"{OLLAMA_URL}/api/embed",
                        json={"model": ollama_embed, "input": texts[:32]},
                    )
                    if r.status_code == 200:
                        embs = r.json().get("embeddings") or []
                        if len(embs) == len(texts):
                            arr = np.asarray(embs, dtype=np.float32)
                            norms = np.linalg.norm(arr, axis=1, keepdims=True)
                            return np.divide(arr, np.maximum(norms, 1e-8))
            except Exception:
                pass
        return await asyncio.to_thread(lambda: np.vstack([_fast_semantic_embed(t) for t in texts]).astype(np.float32))

    async def index_pending_leads_and_train(self, limit: int = 100) -> Dict[str, Any]:
        batch = await asyncio.to_thread(self.db.fetch_unindexed_leads, limit)
        if not batch:
            stats = await asyncio.to_thread(self.get_stats)
            return {"indexed_now": 0, **stats}

        def _prep_docs() -> Tuple[List[str], List[Dict[str, Any]], List[Tuple[str, float]], List[str]]:
            new_docs_l: List[str] = []
            new_metas_l: List[Dict[str, Any]] = []
            db_updates_l: List[Tuple[str, float]] = []
            train_lines_l: List[str] = []
            for lead in batch:
                lid = str(lead["id"])
                score = compute_lead_quality(lead)
                db_updates_l.append((lid, score))
                if lid in self.seen_ids:
                    continue
                doc = _lead_to_doc(lead)
                new_docs_l.append(doc)
                new_metas_l.append(
                    {
                        "id": lid,
                        "country": lead.get("country", "IN"),
                        "state": lead.get("state", ""),
                        "zone": lead.get("zone", ""),
                        "category": lead.get("category", ""),
                        "name": lead.get("name", ""),
                        "phone": lead.get("phone", ""),
                        "email": lead.get("email", ""),
                        "website": lead.get("website", ""),
                        "quality": score,
                        "doc": doc[:300],
                    }
                )
                self.seen_ids.add(lid)
                train_lines_l.append(
                    json.dumps(
                        {
                            "instruction": "Classify this B2B commercial listing and verify contact structure.",
                            "input": doc,
                            "output": json.dumps(
                                {
                                    "country": lead.get("country", "IN"),
                                    "state": lead.get("state", ""),
                                    "category": lead.get("category", ""),
                                    "name": lead.get("name", ""),
                                    "phone": lead.get("phone", ""),
                                    "email": lead.get("email", ""),
                                    "quality_score": score,
                                },
                                ensure_ascii=False,
                            ),
                        },
                        ensure_ascii=False,
                    )
                )
            return new_docs_l, new_metas_l, db_updates_l, train_lines_l

        new_docs, new_metas, db_updates, train_lines = await asyncio.to_thread(_prep_docs)

        new_vecs = await self._embed_texts(new_docs) if new_docs else None

        def _commit_vecs_and_db() -> Dict[str, Any]:
            if new_docs and new_vecs is not None:
                if self.vectors is None or (self.vectors.shape[1] != new_vecs.shape[1]):
                    self.vectors = new_vecs
                else:
                    self.vectors = np.vstack([self.vectors, new_vecs])
                self.metas.extend(new_metas)
                # Phase 5: Append-only delta shard saves (no full vectors.npy rewrite spike on every 120 leads)
                shard_tag = f"{int(time.time() * 1000)}_{len(new_metas)}"
                shard_vec = self.store_dir / f"vectors_delta_{shard_tag}.npy"
                shard_meta = self.store_dir / f"meta_delta_{shard_tag}.jsonl"
                np.save(shard_vec, new_vecs.astype(np.float32))
                with shard_meta.open("w", encoding="utf-8") as sfh:
                    for m in new_metas:
                        sfh.write(json.dumps(m, ensure_ascii=False) + "\n")
                with self.jsonl_path.open("a", encoding="utf-8") as tfh:
                    for ln in train_lines:
                        tfh.write(ln + "\n")
                self.last_trained_count += len(train_lines)
            self.db.mark_leads_indexed(db_updates)
            return {"indexed_now": len(new_docs), **self.get_stats()}

        return await asyncio.to_thread(_commit_vecs_and_db)

    def compact_vector_shards(self) -> Dict[str, Any]:
        """Merges append-only vectors_delta_*.npy shards back into base vectors.npy off-peak."""
        delta_vecs = sorted(self.store_dir.glob("vectors_delta_*.npy"))
        delta_metas = sorted(self.store_dir.glob("meta_delta_*.jsonl"))
        if not delta_vecs and not delta_metas:
            return {"compacted": 0, "total_vectors": len(self.metas)}
        if self.vectors is not None:
            np.save(self.vec_path, self.vectors.astype(np.float32))
        with self.meta_path.open("w", encoding="utf-8") as fh:
            for m in self.metas:
                fh.write(json.dumps(m, ensure_ascii=False) + "\n")
        removed = 0
        for p in delta_vecs + delta_metas:
            try:
                p.unlink()
                removed += 1
            except Exception:
                pass
        return {"compacted": removed, "total_vectors": len(self.metas)}

    async def semantic_search(self, query: str, top_k: int = 8) -> List[Dict[str, Any]]:
        if self.vectors is None or len(self.metas) == 0:
            return []
        qvec = (await self._embed_texts([query]))[0]

        def _search_sync() -> List[Dict[str, Any]]:
            qv = qvec
            if qv.shape[0] != self.vectors.shape[1]:
                qv = _fast_semantic_embed(query, dim=self.vectors.shape[1])
            sims = self.vectors @ qv
            k = min(max(1, top_k), len(self.metas))
            top_idx = np.argsort(sims)[::-1][:k]
            out = []
            for idx in top_idx:
                meta = dict(self.metas[int(idx)])
                meta["score"] = round(float(sims[int(idx)]), 4)
                out.append(meta)
            return out

        return await asyncio.to_thread(_search_sync)

    async def ask_rag(self, question: str, model: str = "qwen2.5:1.5b") -> Dict[str, Any]:
        matches = await self.semantic_search(question, top_k=8)
        summary = await asyncio.to_thread(self.db.get_summary)
        context = {
            "cluster_totals": {"leads": summary.get("total_leads"), "countries": summary.get("countries")},
            "top_matching_businesses": matches,
        }
        answer = ""
        used_model = "vector_rag_direct"
        if model != "none":
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    r = await client.post(
                        f"{OLLAMA_URL}/api/chat",
                        json={
                            "model": model,
                            "stream": False,
                            "keep_alive": "30m",
                            "options": {"num_ctx": 2048, "temperature": 0.2, "num_predict": 220},
                            "messages": [
                                {
                                    "role": "system",
                                    "content": "You analyze B2B leads from the cluster Vector DB concisely. Cite real names, cities, and phones from context only.",
                                },
                                {
                                    "role": "user",
                                    "content": f"Question: {question}\nContext: {json.dumps(context, ensure_ascii=False)}",
                                },
                            ],
                        },
                    )
                    if r.status_code == 200:
                        answer = r.json().get("message", {}).get("content", "").strip()
                        used_model = f"ollama:{model}"
            except Exception:
                pass
        if not answer:
            answer = (
                f"Found {len(matches)} semantic matches in local Vector DB "
                f"({self.get_stats()['vectors_count']} total indexed vectors)."
            )
        return {"ok": True, "model": used_model, "answer": answer, "matches": matches}

    def get_stats(self) -> Dict[str, Any]:
        db_stats = self.db.get_vector_stats()
        return {
            "vectors_count": len(self.metas),
            "vector_dim": int(self.vectors.shape[1]) if self.vectors is not None else VECTOR_DIM,
            "training_samples": self.last_trained_count,
            "jsonl_path": str(self.jsonl_path),
            **db_stats,
        }
