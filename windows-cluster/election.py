"""
windows-cluster/election.py
Deterministic Peer-to-Peer Coordinator Election & 60s Dead-Job Reclaim Engine.
Rule: Among all online peers (last heartbeat <= 15s), the lowest NODE_ID is Active Coordinator.
"""

from __future__ import annotations

import os
import threading
import time
from typing import Any, Dict, List, Optional


HEARTBEAT_TIMEOUT_SEC = float(os.getenv("HEARTBEAT_TIMEOUT_SEC", "15.0"))
DEAD_NODE_JOB_RECLAIM_SEC = float(os.getenv("DEAD_NODE_JOB_RECLAIM_SEC", "60.0"))


class ClusterElectionState:
    """In-memory peer state table + deterministic lowest-NODE_ID coordinator election."""

    def __init__(self, self_node_id: int, self_url: str, configured_peers: List[str]):
        self.self_node_id = int(self_node_id)
        self.self_url = str(self_url).rstrip("/")
        self.configured_peers = [p.strip().rstrip("/") for p in configured_peers if p.strip()]
        self._lock = threading.RLock()
        self.peers: Dict[int, Dict[str, Any]] = {}
        self.started_at = time.time()

    def update_self(self, payload: Dict[str, Any]) -> None:
        with self._lock:
            self.peers[self.self_node_id] = {
                **payload,
                "node_id": self.self_node_id,
                "node_url": self.self_url,
                "last_seen_ts": time.time(),
            }

    def record_heartbeat(self, hb: Dict[str, Any]) -> None:
        nid = int(hb.get("node_id") or 0)
        if nid <= 0:
            return
        with self._lock:
            self.peers[nid] = {
                **hb,
                "node_id": nid,
                "node_url": str(hb.get("node_url") or "").rstrip("/"),
                "last_seen_ts": time.time(),
            }

    def get_online_nodes(self, now: Optional[float] = None) -> List[Dict[str, Any]]:
        t = now if now is not None else time.time()
        with self._lock:
            out: List[Dict[str, Any]] = []
            for nid, info in sorted(self.peers.items()):
                age = t - float(info.get("last_seen_ts") or 0.0)
                if age <= HEARTBEAT_TIMEOUT_SEC and info.get("status") != "offline":
                    out.append({**info, "online": True, "heartbeat_age_sec": round(age, 1)})
            return out

    def get_all_nodes_snapshot(self, now: Optional[float] = None) -> List[Dict[str, Any]]:
        t = now if now is not None else time.time()
        coord_id = self.get_active_coordinator_id(t)
        with self._lock:
            snapshot: List[Dict[str, Any]] = []
            for nid in sorted(set(self.peers.keys()) | {self.self_node_id}):
                info = self.peers.get(nid)
                if not info:
                    snapshot.append(
                        {
                            "node_id": nid,
                            "node_url": self.self_url if nid == self.self_node_id else "",
                            "status": "offline",
                            "online": False,
                            "is_coordinator": nid == coord_id,
                            "heartbeat_age_sec": None,
                        }
                    )
                    continue
                age = t - float(info.get("last_seen_ts") or 0.0)
                online = age <= HEARTBEAT_TIMEOUT_SEC and info.get("status") != "offline"
                snapshot.append(
                    {
                        **info,
                        "online": online,
                        "status": info.get("status") if online else "offline",
                        "is_coordinator": online and nid == coord_id,
                        "heartbeat_age_sec": round(age, 1),
                    }
                )
            return snapshot

    def get_active_coordinator_id(self, now: Optional[float] = None) -> int:
        online = self.get_online_nodes(now)
        healthy_ids = [int(n["node_id"]) for n in online if n.get("status") != "draining_ups"]
        if healthy_ids:
            return min(healthy_ids)
        if online:
            return min(int(n["node_id"]) for n in online)
        return self.self_node_id

    def am_i_coordinator(self, now: Optional[float] = None) -> bool:
        return self.get_active_coordinator_id(now) == self.self_node_id

    def get_dead_worker_node_ids(self, running_jobs: List[Dict[str, Any]], now: Optional[float] = None) -> List[int]:
        t = now if now is not None else time.time()
        dead: set[int] = set()
        with self._lock:
            for job in running_jobs:
                nid = job.get("assigned_node_id")
                if nid is None:
                    continue
                nid = int(nid)
                peer = self.peers.get(nid)
                if not peer:
                    # Unknown node or never seen for >60s since job was last touched
                    if (t - float(job.get("updated_at") or 0.0)) > DEAD_NODE_JOB_RECLAIM_SEC:
                        dead.add(nid)
                    continue
                age = t - float(peer.get("last_seen_ts") or 0.0)
                if age > DEAD_NODE_JOB_RECLAIM_SEC or peer.get("status") == "draining_ups":
                    dead.add(nid)
        return sorted(dead)

    def get_idle_healthy_nodes(self, running_jobs: List[Dict[str, Any]], now: Optional[float] = None) -> List[Dict[str, Any]]:
        busy_ids = {int(j["assigned_node_id"]) for j in running_jobs if j.get("assigned_node_id") is not None}
        online = self.get_online_nodes(now)
        return [
            n
            for n in online
            if n.get("status") == "online"
            and int(n["node_id"]) not in busy_ids
            and not (n.get("hardware") or {}).get("should_emergency_drain", False)
        ]

    def get_online_peer_urls(self, now: Optional[float] = None) -> List[str]:
        urls = set(self.configured_peers)
        for n in self.get_online_nodes(now):
            u = str(n.get("node_url") or "").rstrip("/")
            if u and u != self.self_url and int(n["node_id"]) != self.self_node_id:
                urls.add(u)
        return sorted(urls)
