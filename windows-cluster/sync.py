"""
windows-cluster/sync.py
Peer-to-Peer delta replication (POST /api/sync/push + GET /api/sync/pull)
and optional clean-lead streaming uplink to api.scraper.co.in (/api/local-uplink/leads).
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, List

import httpx

from db import ClusterDB


class PeerSyncManager:
    """Non-blocking P2P replication + optional cloud lead uplink."""

    def __init__(
        self,
        db: ClusterDB,
        self_node_id: int,
        api_key: str,
        live_server_url: str = "",
        master_key: str = "",
    ):
        self.db = db
        self.self_node_id = int(self_node_id)
        self.api_key = str(api_key or "").strip()
        self.live_server_url = str(live_server_url or "").strip().rstrip("/")
        self.master_key = str(master_key or "").strip()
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
        return {"Content-Type": "application/json", "X-API-Key": self.api_key}

    async def push_delta_to_peers(
        self,
        peer_urls: List[str],
        jobs_delta: List[Dict[str, Any]],
        leads_delta: List[Dict[str, Any]],
    ) -> None:
        if not peer_urls or (not jobs_delta and not leads_delta):
            return
        payload = {
            "from_node_id": self.self_node_id,
            "jobs": jobs_delta,
            "leads": leads_delta,
        }
        async with httpx.AsyncClient(timeout=4.0) as client:
            tasks = [
                self._push_single_peer(client, url, payload)
                for url in peer_urls
                if url
            ]
            await asyncio.gather(*tasks, return_exceptions=True)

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
        async with httpx.AsyncClient(timeout=6.0) as client:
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
                        mj, ml = self.db.merge_sync_deltas(jobs, leads)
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
            async with httpx.AsyncClient(timeout=10.0) as client:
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
