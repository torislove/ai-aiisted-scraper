"""
windows-cluster/election.py
Dynamic Unlimited-Node Peer-to-Peer Coordinator Election & Capability-Aware Scheduler.
Supports unlimited PCs, Laptops, and Android/Mobile workers joining via POST /api/p2p/join.
"""

from __future__ import annotations

import os
import socket
import struct
import threading
import time
from typing import Any, Dict, List, Optional


HEARTBEAT_TIMEOUT_SEC = float(os.getenv("HEARTBEAT_TIMEOUT_SEC", "45.0"))
DEAD_NODE_JOB_RECLAIM_SEC = float(os.getenv("DEAD_NODE_JOB_RECLAIM_SEC", "60.0"))


def send_wake_on_lan(mac_address: str, broadcast_ip: str = "255.255.255.255", port: int = 9) -> bool:
    clean = "".join(ch for ch in str(mac_address or "") if ch in "0123456789abcdefABCDEF")
    if len(clean) != 12:
        return False
    payload = b"\xff" * 6 + bytes.fromhex(clean) * 16
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.sendto(payload, (broadcast_ip, port))
        return True
    except Exception:
        return False


class ClusterElectionState:
    """In-memory peer state table + dynamic peer registry + deterministic coordinator election."""

    def __init__(self, self_node_id: int, self_url: str, configured_peers: List[str]):
        self.self_node_id = int(self_node_id)
        self.self_url = str(self_url).rstrip("/")
        self.configured_peers: set[str] = {p.strip().rstrip("/") for p in configured_peers if p.strip()}
        self._lock = threading.RLock()
        self.peers: Dict[int, Dict[str, Any]] = {}
        self.started_at = time.time()

    def register_peer_url(self, peer_url: str) -> None:
        clean = str(peer_url or "").strip().rstrip("/")
        if clean and clean != self.self_url:
            with self._lock:
                self.configured_peers.add(clean)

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
        url = str(hb.get("node_url") or "").strip().rstrip("/")
        with self._lock:
            if url and url != self.self_url:
                self.configured_peers.add(url)
            self.peers[nid] = {
                **hb,
                "node_id": nid,
                "node_url": url or self.peers.get(nid, {}).get("node_url", ""),
                "last_seen_ts": time.time(),
            }

    def touch_peer(self, node_id: int) -> None:
        """Refreshes peer liveness timestamp whenever sync deltas or agent-talk arrive."""
        nid = int(node_id or 0)
        if nid <= 0 or nid == self.self_node_id:
            return
        with self._lock:
            if nid in self.peers:
                self.peers[nid]["last_seen_ts"] = time.time()
                self.peers[nid]["status"] = "online"
            else:
                self.peers[nid] = {"node_id": nid, "node_url": "", "status": "online", "last_seen_ts": time.time()}

    def get_online_nodes(self, now: Optional[float] = None) -> List[Dict[str, Any]]:
        t = now if now is not None else time.time()
        with self._lock:
            out: List[Dict[str, Any]] = []
            for nid, info in sorted(self.peers.items()):
                age = t - float(info.get("last_seen_ts") or 0.0)
                is_self = int(nid) == self.self_node_id
                online_ok = (info.get("status") not in ("offline", "draining_ups")) if is_self else (age <= HEARTBEAT_TIMEOUT_SEC and info.get("status") != "offline")
                if online_ok:
                    out.append({**info, "online": True, "heartbeat_age_sec": round(age, 1)})
            return out

    def get_all_nodes_snapshot(self, db_peers: Optional[List[Dict[str, Any]]] = None, now: Optional[float] = None) -> List[Dict[str, Any]]:
        t = now if now is not None else time.time()
        coord_id = self.get_active_coordinator_id(t)
        with self._lock:
            known_ids = set(self.peers.keys()) | {self.self_node_id}
            db_map: Dict[int, Dict[str, Any]] = {}
            for p in db_peers or []:
                nid = int(p.get("node_id") or 0)
                if nid > 0:
                    known_ids.add(nid)
                    db_map[nid] = p

            snapshot: List[Dict[str, Any]] = []
            for nid in sorted(known_ids):
                info = self.peers.get(nid)
                if not info:
                    dbp = db_map.get(nid, {})
                    snapshot.append(
                        {
                            "node_id": nid,
                            "node_url": dbp.get("node_url") or (self.self_url if nid == self.self_node_id else ""),
                            "status": "sleeping" if dbp.get("device_class") == "laptop" else "offline",
                            "online": False,
                            "is_coordinator": nid == coord_id,
                            "heartbeat_age_sec": None,
                            "hardware": {
                                "device_class": dbp.get("device_class", "unknown"),
                                "machine_role": dbp.get("device_class", "unknown"),
                                "gpu_name": dbp.get("gpu_name", ""),
                                "gpu_vendor": dbp.get("gpu_vendor", "cpu"),
                                "mac_addr": dbp.get("mac_addr", ""),
                            },
                        }
                    )
                    continue
                age = t - float(info.get("last_seen_ts") or 0.0)
                is_self = int(nid) == self.self_node_id
                online = (info.get("status") not in ("offline", "draining_ups")) if is_self else (age <= HEARTBEAT_TIMEOUT_SEC and info.get("status") != "offline")
                hw = info.get("hardware") or {}
                off_status = "sleeping" if hw.get("device_class") == "laptop" else "offline"
                snapshot.append(
                    {
                        **info,
                        "online": online,
                        "status": info.get("status") if online else off_status,
                        "is_coordinator": online and nid == coord_id,
                        "heartbeat_age_sec": round(age, 1),
                    }
                )
            return snapshot

    def get_active_coordinator_id(self, now: Optional[float] = None) -> int:
        online = self.get_online_nodes(now)
        # Prefer healthy desktop nodes over mobile-android / draining nodes as coordinator
        desktop_healthy = [
            int(n["node_id"])
            for n in online
            if n.get("status") != "draining_ups"
            and (n.get("hardware") or {}).get("device_class") != "mobile-android"
        ]
        if desktop_healthy:
            return min(desktop_healthy)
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
                    if (t - float(job.get("updated_at") or 0.0)) > DEAD_NODE_JOB_RECLAIM_SEC:
                        dead.add(nid)
                    continue
                age = t - float(peer.get("last_seen_ts") or 0.0)
                if age > DEAD_NODE_JOB_RECLAIM_SEC or peer.get("status") in ("draining_ups", "offline", "sleeping"):
                    dead.add(nid)
        return sorted(dead)

    def get_idle_healthy_nodes(self, running_jobs: List[Dict[str, Any]], now: Optional[float] = None) -> List[Dict[str, Any]]:
        busy_counts: Dict[int, int] = {}
        for j in running_jobs:
            nid = j.get("assigned_node_id")
            if nid is not None:
                busy_counts[int(nid)] = busy_counts.get(int(nid), 0) + 1
        online = self.get_online_nodes(now)
        slots: List[Dict[str, Any]] = []
        for n in online:
            if n.get("status") != "online":
                continue
            hw = n.get("hardware") or {}
            if hw.get("should_emergency_drain", False):
                continue
            nid = int(n["node_id"])
            max_slots = max(1, min(6, int(hw.get("worker_slots") or 1)))
            open_cnt = max(0, max_slots - busy_counts.get(nid, 0))
            for _ in range(open_cnt):
                slots.append(n)
        return slots

    def get_online_peer_urls(self, now: Optional[float] = None) -> List[str]:
        with self._lock:
            urls = set(self.configured_peers)
        for n in self.get_online_nodes(now):
            u = str(n.get("node_url") or "").rstrip("/")
            if u and u != self.self_url and int(n["node_id"]) != self.self_node_id:
                urls.add(u)
        return sorted(urls)
