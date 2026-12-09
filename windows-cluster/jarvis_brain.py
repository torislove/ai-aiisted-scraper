"""
windows-cluster/jarvis_brain.py
J.A.R.V.I.S. Long-Context Multi-Turn AI Co-Pilot + Live Tool Dispatcher.
Searches BOTH Pre-Trained Curriculum Knowledge (Villages, Mandals, States, Taxonomies,
Buyer Psychology, 12 Engines) AND Live Scraped Business Leads Vector Store.
"""

from __future__ import annotations

import json
import os
from typing import Any, Awaitable, Callable, Dict, List, Optional

import httpx

from db import ClusterDB
from estimator import estimate_district_completeness
from knowledge_trainer import CurriculumKnowledgeTrainer
from llm_trainer import LocalVectorTrainer
from storage_tier import TieredStorageManager


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")


class JarvisBrain:
    def __init__(
        self,
        db: ClusterDB,
        trainer: LocalVectorTrainer,
        storage: TieredStorageManager,
        node_id: int,
        knowledge: Optional[CurriculumKnowledgeTrainer] = None,
    ):
        self.db = db
        self.trainer = trainer
        self.storage = storage
        self.node_id = int(node_id)
        self.knowledge = knowledge

    def _detect_action_intent(self, text: str) -> Dict[str, Any]:
        low = str(text or "").lower()
        if any(k in low for k in ("run live training", "5 epochs", "train neural", "epoch training", "improve accuracy")):
            return {"action": "run_epoch_training"}
        if any(k in low for k in ("software companies", "prioritize tech", "it companies", "start software")):
            return {"action": "prioritize_software"}
        if any(k in low for k in ("pretrain", "pre-train", "train first", "train curriculum", "learn taxonom")):
            return {"action": "train_curriculum"}
        if any(k in low for k in ("mandal", "village")):
            if any(k in low for k in ("seed", "start", "queue", "scrape", "run")):
                return {"action": "seed_mandals"}
        if any(k in low for k in ("work safe", "work-safe", "slow down main pc", "quiet mode")):
            return {"action": "tune_mode", "perf_mode": "work_safe"}
        if any(k in low for k in ("turbo", "full speed", "max ram", "full potential")):
            return {"action": "tune_mode", "perf_mode": "turbo"}
        if "balanced" in low and ("mode" in low or "switch" in low):
            return {"action": "tune_mode", "perf_mode": "balanced"}
        if any(k in low for k in ("discover", "missing categor", "new taxonom", "internet taxonom")):
            return {"action": "discover_taxonomies", "country": "IN"}
        if any(k in low for k in ("archive", "2 tb", "2tb", "hdd", "vault")):
            return {"action": "archive_vault"}
        if any(k in low for k in ("update all", "push update", "ota update", "update apps")):
            return {"action": "push_ota_update"}
        if any(k in low for k in ("retry failed", "retry err")):
            return {"action": "retry_failed"}
        if any(k in low for k in ("seed india", "start india", "seed all")):
            return {"action": "seed_india"}
        return {"action": "none"}

    async def chat(
        self,
        message: str,
        session_id: str,
        nodes_snapshot: List[Dict[str, Any]],
        hw: Dict[str, Any],
        action_runner: Optional[Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
    ) -> Dict[str, Any]:
        clean_msg = str(message or "").strip()
        if not clean_msg:
            return {"ok": False, "reply": "Awaiting command input."}

        self.db.append_jarvis_message("user", clean_msg, session_id=session_id)

        intent = self._detect_action_intent(clean_msg)
        action_result: Optional[Dict[str, Any]] = None
        if intent["action"] != "none" and action_runner is not None:
            try:
                action_result = await action_runner(intent)
            except Exception as exc:
                action_result = {"ok": False, "error": str(exc)}

        summary = self.db.get_summary()
        vec_matches = await self.trainer.semantic_search(clean_msg, top_k=5)
        know_matches = self.knowledge.search_knowledge(clean_msg, top_k=5) if self.knowledge else []
        training_stages = self.db.get_training_stages()
        geo_sum = self.db.get_geo_universe_summary()
        dist_estimates = estimate_district_completeness(self.db)[:6]
        storage_st = self.storage.get_status()
        history = self.db.get_jarvis_history(session_id=session_id, limit=14)
        tree_stats = self.db.get_structured_taxonomy_tree()
        online_learnings = self.db.get_online_learnings(limit=5)
        train_metrics = self.db.get_training_metrics(limit=6)

        online_nodes = [
            f"Node #{n.get('node_id')} ({(n.get('hardware') or {}).get('device_class')}, GPU={(n.get('hardware') or {}).get('gpu_name')}, {n.get('status')})"
            for n in nodes_snapshot
        ]
        ctx_payload = {
            "cluster": {
                "total_leads": summary.get("total_leads", 0),
                "jobs": summary.get("jobs", {}),
                "countries": summary.get("countries", []),
                "nodes": online_nodes,
            },
            "training_stages_plain": [f"{s['title']}: {s['plain_summary']}" for s in training_stages],
            "live_model_epochs": [
                f"Epoch {m['epoch']}/{m['total_epochs']}: acc={m['val_acc']}%, loss={m['loss']} ({m['backend']})"
                for m in train_metrics[-3:]
            ],
            "online_learnings": [f"{l['topic']}: {l['summary']}" for l in online_learnings],
            "umbrella_tree": {
                "umbrellas": tree_stats.get("umbrellas_count", 0),
                "sub_umbrellas": tree_stats.get("sub_umbrellas_count", 0),
                "sub_categories": tree_stats.get("sub_categories_count", 0),
                "names": [u["umbrella"] for u in (tree_stats.get("umbrellas") or [])],
            },
            "geo_universe": {"total_hubs": geo_sum["total_hubs"], "places_covered": geo_sum["total_places_covered"]},
            "job_routing_strategy": (
                "1) India-First Priority: Cities/Districts -> 6,500+ Mandal Hubs covering 555,734 Indian villages -> US/GB/AU/AE -> Global 11. "
                "2) Multi-Slot RAM Pool: Assigns 3-6 concurrent zones to 32GB desktops, 1-2 cool zones to gaming laptops, HTTP jobs to Android phones. "
                "3) All 12 Engines Parallel + 4-Quadrant Micro-Grid Zoom when Maps hits 45+ leads + Country Buyer Psychology words + 25-lead SQLite WAL checkpoints + E: 2TB HDD Vault."
            ),
            "online_best_practices": [
                "Auto-discovers missing commercial categories via taxonomy_explorer & public B2B web terms.",
                "Rotates per-engine cooldowns automatically if rate_limited while keeping other 11 engines extracting.",
                "Cleanly repairs +91/+1/+44/+61/+971 phones & removes aggregator links before indexing into SSD Vector DB."
            ],
            "knowledge_facts": [k.get("text") for k in know_matches],
            "storage": {"hot_dir": storage_st.get("hot_dir"), "cold_archive_dir": storage_st.get("cold_archive_dir")},
            "district_estimates_top": dist_estimates,
            "lead_matches": [m.get("doc") for m in vec_matches],
            "action_executed": action_result,
        }

        model = hw.get("llm_model") or "qwen2.5:1.5b"
        reply = ""
        used_model = "jarvis_deterministic_core"

        if model and model != "none" and not hw.get("thermal_throttled"):
            messages = [
                {
                    "role": "system",
                    "content": (
                        "You are J.A.R.V.I.S., the intelligent voice & ops co-pilot of this scraping cluster. "
                        "Always answer directly and confidently in clear, simple plain English using the concrete facts in Live Context JSON "
                        "(training_stages_plain, geo_universe, job_routing_strategy, online_best_practices, cluster, storage, and lead_matches). "
                        "Never claim data is missing when it is right there in Context!"
                    ),
                },
                *[{"role": m["role"], "content": m["content"][:500]} for m in history[:-1][-8:]],
                {"role": "user", "content": f"User: {clean_msg}\nLive Context JSON:\n{json.dumps(ctx_payload, ensure_ascii=False)}"},
            ]
            try:
                async with httpx.AsyncClient(timeout=18.0) as client:
                    r = await client.post(
                        f"{OLLAMA_URL}/api/chat",
                        json={
                            "model": model,
                            "stream": False,
                            "keep_alive": "3m",
                            "options": {"num_ctx": 4096, "temperature": 0.25, "num_predict": 420},
                            "messages": messages,
                        },
                    )
                    if r.status_code == 200:
                        reply = r.json().get("message", {}).get("content", "").strip()
                        used_model = f"ollama:{model}"
            except Exception:
                pass

        if not reply:
            jobs = summary.get("jobs") or {}
            lead_cnt = summary.get("total_leads") or 0
            parts = [
                f"Training & Cluster Ready: {geo_sum['total_places_covered']:,} places & villages mapped into {geo_sum['total_hubs']:,} hubs."
            ]
            if training_stages:
                parts.append(training_stages[-1]["plain_summary"])
            parts.append(f"Live Harvest: {lead_cnt} verified leads across {jobs.get('completed', 0)}/{jobs.get('total', 0)} jobs.")
            if action_result:
                parts.append(f"Executed '{intent['action']}': {json.dumps(action_result, ensure_ascii=False)[:160]}.")
            elif know_matches:
                parts.append(f"Knowledge Recall: {know_matches[0].get('text', '')[:180]}")
            if vec_matches:
                parts.append(f"Top matching business: {vec_matches[0].get('name', '')} ({vec_matches[0].get('zone', '')}).")
            reply = " ".join(parts)

        self.db.append_jarvis_message("assistant", reply, session_id=session_id, meta={"model": used_model, "action": intent["action"]})
        return {
            "ok": True,
            "model": used_model,
            "reply": reply,
            "action": intent["action"],
            "action_result": action_result,
            "matches": vec_matches,
            "knowledge_matches": know_matches,
            "history": self.db.get_jarvis_history(session_id=session_id, limit=20),
        }
