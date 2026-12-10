"""
windows-cluster/sync.py
Peer-to-Peer delta replication (POST /api/sync/push + GET /api/sync/pull)
and optional clean-lead streaming uplink to api.scraper.co.in (/api/local-uplink/leads).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import subprocess
import threading
from pathlib import Path
from typing import Any, Dict, List

import httpx

from db import ClusterDB, now_epoch
from swarm_bus import get_http_client_kwargs


class PeerSyncManager:
    """Non-blocking P2P replication + optional cloud lead uplink."""

    def __init__(
        self,
        db: ClusterDB,
        self_node_id: int,
        api_key: str,
        live_server_url: str = "",
        master_key: str = "",
        cluster_token: str = "",
    ):
        self.db = db
        self.self_node_id = int(self_node_id)
        self.api_key = str(api_key or "").strip()
        self.cluster_token = str(cluster_token or "").strip()
        self.live_server_url = str(live_server_url or "").strip().rstrip("/")
        self.master_key = str(master_key or "").strip()
        self.local_seq: int = 0
        self._spool_lock = threading.Lock()
        self.offline_spool_path = Path(self.db.db_path).parent / f"offline_sync_spool_{self.self_node_id}.jsonl"
        self._http_client: httpx.AsyncClient | None = None
        self._http_loop_id: int = 0
        self.stats: Dict[str, Any] = {
            "pushes_ok": 0,
            "pushes_failed": 0,
            "pulls_ok": 0,
            "replicated_leads": 0,
            "cloud_uploaded": 0,
            "cloud_errors": 0,
            "last_sync_at": 0.0,
        }

    def _headers(self) -> Dict[str, str]:
        h = {"Content-Type": "application/json", "X-API-Key": self.api_key}
        if self.cluster_token:
            h["X-Cluster-Token"] = self.cluster_token
        return h

    def _client(self, timeout: float = 6.0) -> httpx.AsyncClient:
        loop_id = id(asyncio.get_running_loop())
        if self._http_client is None or self._http_client.is_closed or self._http_loop_id != loop_id:
            self._http_client = httpx.AsyncClient(**get_http_client_kwargs(timeout=timeout))
            self._http_loop_id = loop_id
        return self._http_client

    async def push_delta_to_peers(
        self,
        peer_urls: List[str],
        jobs_delta: List[Dict[str, Any]],
        leads_delta: List[Dict[str, Any]],
    ) -> None:
        if not jobs_delta and not leads_delta:
            return
        self.local_seq += 1
        epoch_val = int(self.db.get_meta("cluster_epoch", "1") or 1)
        payload = {
            "from_node_id": self.self_node_id,
            "sender_now": now_epoch(),
            "cluster_epoch": epoch_val,
            "local_seq": self.local_seq,
            "batch_id": f"n{self.self_node_id}_{self.local_seq}_{int(now_epoch() * 1000)}",
            "jobs": jobs_delta,
            "leads": leads_delta,
        }
        if not peer_urls:
            self._append_offline_spool(payload)
            return
        before_ok = int(self.stats.get("pushes_ok") or 0)
        client = self._client(timeout=4.0)
        tasks = [
            self._push_single_peer(client, url, payload)
            for url in peer_urls
            if url
        ]
        await asyncio.gather(*tasks, return_exceptions=True)
        if int(self.stats.get("pushes_ok") or 0) == before_ok:
            self._append_offline_spool(payload)

    def _append_offline_spool(self, payload: Dict[str, Any]) -> None:
        with self._spool_lock:
            self.offline_spool_path.parent.mkdir(parents=True, exist_ok=True)
            with self.offline_spool_path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(payload, ensure_ascii=False) + "\n")

    def offline_spool_count(self) -> int:
        if not self.offline_spool_path.exists():
            return 0
        try:
            with self.offline_spool_path.open("r", encoding="utf-8", errors="ignore") as fh:
                return sum(1 for ln in fh if ln.strip())
        except Exception:
            return 0

    async def flush_offline_spool(self, peer_urls: List[str]) -> Dict[str, int]:
        """Dual-band Wi-Fi reconnect store-and-forward flush (idempotent via batch_id)."""
        if not peer_urls or not self.offline_spool_path.exists():
            return {"flushed_batches": 0, "flushed_leads": 0, "remaining_batches": self.offline_spool_count()}
        with self._spool_lock:
            lines = [ln for ln in self.offline_spool_path.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip()]
        if not lines:
            return {"flushed_batches": 0, "flushed_leads": 0, "remaining_batches": 0}

        client = self._client(timeout=5.0)
        flushed_batches = 0
        flushed_leads = 0
        remaining: List[str] = []
        for idx, ln in enumerate(lines):
            try:
                payload = json.loads(ln)
            except Exception:
                continue
            before_ok = int(self.stats.get("pushes_ok") or 0)
            await asyncio.gather(
                *[self._push_single_peer(client, url, payload) for url in peer_urls if url],
                return_exceptions=True,
            )
            if int(self.stats.get("pushes_ok") or 0) > before_ok:
                flushed_batches += 1
                flushed_leads += len(payload.get("leads") or [])
            else:
                remaining = lines[idx:]
                break

        with self._spool_lock:
            if remaining:
                self.offline_spool_path.write_text("\n".join(remaining) + "\n", encoding="utf-8")
            else:
                self.offline_spool_path.unlink(missing_ok=True)
        return {"flushed_batches": flushed_batches, "flushed_leads": flushed_leads, "remaining_batches": len(remaining)}

    async def _push_single_peer(self, client: httpx.AsyncClient, peer_url: str, payload: Dict[str, Any]) -> None:
        try:
            r = await client.post(f"{peer_url}/api/sync/push", json=payload, headers=self._headers())
            if r.status_code < 400:
                self.stats["pushes_ok"] += 1
                self.stats["replicated_leads"] += len(payload.get("leads") or [])
                self.stats["last_sync_at"] = __import__("time").time()
            else:
                self.stats["pushes_failed"] += 1
        except Exception:
            self.stats["pushes_failed"] += 1

    async def pull_catchup_from_peers(self, peer_urls: List[str]) -> Dict[str, int]:
        """Called at startup (after power cut) and periodically to merge missed deltas from online peers."""
        total_jobs = 0
        total_leads = 0
        if not peer_urls:
            return {"merged_jobs": 0, "merged_leads": 0}

        floor_ts = float(self.db.get_meta("sync_floor_ts", "0") or 0.0)
        since = max(floor_ts, self.db.get_max_updated_at() - 120.0)
        client = self._client(timeout=6.0)
        for url in peer_urls:
            cursor = since
            try:
                for _ in range(10):  # paginate up to 10,000 deltas safely
                    r = await client.get(
                        f"{url}/api/sync/pull",
                        params={"since": f"{cursor:.6f}", "limit": "1000"},
                        headers=self._headers(),
                    )
                    if r.status_code >= 400:
                        break
                    data = r.json()
                    peer_floor = float(data.get("sync_floor_ts") or 0.0)
                    if peer_floor > floor_ts:
                        floor_ts = peer_floor
                        self.db.set_meta("sync_floor_ts", str(floor_ts))
                        cursor = max(cursor, floor_ts)
                    jobs = data.get("jobs") or []
                    leads = data.get("leads") or []
                    if not jobs and not leads:
                        break
                    mj, ml = await asyncio.to_thread(
                        self.db.merge_sync_deltas,
                        jobs,
                        leads,
                        float(data.get("server_now") or 0.0),
                    )
                    total_jobs += mj
                    total_leads += ml
                    latest = float(data.get("latest_ts") or cursor)
                    if latest <= cursor or (len(jobs) < 1000 and len(leads) < 1000):
                        break
                    cursor = latest
                self.stats["pulls_ok"] += 1
                self.stats["last_sync_at"] = __import__("time").time()
            except Exception:
                continue
        return {"merged_jobs": total_jobs, "merged_leads": total_leads}

    async def forward_leads_to_cloud_uplink(self, leads_batch: List[Dict[str, Any]], job: Dict[str, Any]) -> None:
        """Optional: forward clean deduplicated leads ONLY to live server /api/local-uplink/leads."""
        if not self.live_server_url or not self.master_key or not leads_batch:
            return
        headers = {"Content-Type": "application/json", "x-master-key": self.master_key}
        compact = [
            {
                "id": l.get("id"),
                "placeId": l.get("place_id") or l.get("placeId") or "",
                "name": l.get("name"),
                "phone": l.get("phone") or "",
                "mobilePhone": l.get("phone") or "",
                "email": l.get("email") or "",
                "website": l.get("website") or "",
                "address": l.get("address") or "",
                "city": job.get("district") or job.get("state") or "",
                "zone": job.get("zone") or "",
                "category": job.get("category") or "",
                "country": job.get("country") or "IN",
                "source": l.get("source_engine") or "windows_cluster",
            }
            for l in leads_batch[:50]
            if l.get("name")
        ]
        if not compact:
            return
        try:
            client = self._client(timeout=10.0)
            r = await client.post(
                f"{self.live_server_url}/api/local-uplink/leads",
                json={"leads": compact, "sessionId": f"cluster_{job.get('id')}"},
                headers=headers,
            )
            if r.status_code < 400:
                self.stats["cloud_uploaded"] += len(compact)
            else:
                self.stats["cloud_errors"] += 1
        except Exception:
            self.stats["cloud_errors"] += 1

    async def pull_ota_model_from_coordinator(
        self,
        coord_url: str,
        vram_gb: float,
        models_dir: Path,
        expected_sha256_override: str = "",
        run_ollama_create: bool = False,
    ) -> Dict[str, Any]:
        """Pulls VRAM-matched GGUF via HTTP Range resume, verifies exact SHA-256, and registers atomically."""
        models_dir.mkdir(parents=True, exist_ok=True)
        headers = self._headers()
        async with httpx.AsyncClient(timeout=30.0) as client:
            mr = await client.get(f"{coord_url.rstrip('/')}/api/ota/manifest.json", headers=headers)
            if mr.status_code >= 400:
                return {"ok": False, "reason": f"manifest HTTP {mr.status_code}"}
            manifest = mr.json()
            entries = manifest.get("models") or []
            if not entries:
                return {"ok": False, "reason": "no models in manifest"}
            want_7b = float(vram_gb or 0.0) >= 12.0
            chosen = next((m for m in entries if (m.get("vram_tier") == "7b_12gb_plus") == want_7b), entries[0])
            fname = Path(chosen["filename"]).name
            exp_sha = str(expected_sha256_override or chosen.get("sha256") or "").lower()
            total_bytes = int(chosen.get("size_bytes") or 0)
            part_path = models_dir / f"{fname}.part"
            final_path = models_dir / fname

            offset = part_path.stat().st_size if part_path.exists() else 0
            if total_bytes > 0 and offset > total_bytes:
                offset = 0
                part_path.unlink(missing_ok=True)

            dl_url = f"{coord_url.rstrip('/')}{chosen['download_url']}"
            dl_headers = {**headers}
            if offset > 0:
                dl_headers["Range"] = f"bytes={offset}-"
            resp = await client.get(dl_url, headers=dl_headers)
            if resp.status_code not in (200, 206):
                return {"ok": False, "reason": f"download HTTP {resp.status_code}"}
            mode = "ab" if (resp.status_code == 206 and offset > 0) else "wb"
            with part_path.open(mode) as fh:
                fh.write(resp.content)

        actual_sha = hashlib.sha256(part_path.read_bytes()).hexdigest().lower()
        if exp_sha and actual_sha != exp_sha:
            part_path.unlink(missing_ok=True)
            return {"ok": False, "reason": "sha256_mismatch", "expected": exp_sha, "actual": actual_sha}

        part_path.replace(final_path)
        if run_ollama_create and chosen.get("modelfile"):
            mf_path = models_dir / Path(chosen["modelfile"]).name
            if mf_path.exists():
                subprocess.run(["ollama", "create", "scraper-ai-custom", "-f", str(mf_path)], capture_output=True, text=True, timeout=120)
        return {"ok": True, "filename": fname, "sha256": actual_sha, "path": str(final_path)}
