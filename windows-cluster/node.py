"""
windows-cluster/node.py
All-Master Unlimited-Node Peer-to-Peer Cluster (Desktops + Laptops + Android Mobiles).
Features: Wi-Fi UDP Auto-Discovery & Auto-MAC, Unbottlenecked Multi-Slot System-RAM Pool,
Live Work-Safe/Balanced/Turbo Tuning, 3D Globe SSE Stream, Managed TLS Sidecar (:5003),
12-Engine Parallel Bridge, Small Monitor LLM, Vector DB RAG + CUDA Trainer, & Android PWA.
"""

from __future__ import annotations

import asyncio
import base64
import gc
import json
import os
import signal
import subprocess
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response, StreamingResponse
from pydantic import BaseModel

from db import ClusterDB, now_epoch
from code_trainer import run_full_code_and_repo_training
from dataset_builder import audit_training_dataset, build_gold_training_corpus
from discovery import WifiAutoDiscovery, detect_lan_network_info
from election import ClusterElectionState, send_wake_on_lan
from email_enricher import run_work_safe_email_enrichment
from estimator import estimate_district_completeness
from google_categories import sync_all_google_categories_to_tree
from hardware import get_hardware_telemetry
from jarvis_brain import JarvisBrain
from knowledge_trainer import CurriculumKnowledgeTrainer
from llm_monitor import LocalMonitorLLM
from llm_trainer import LocalVectorTrainer
from model_manager import (
    enforce_single_ollama_model,
    get_loaded_ollama_models,
    get_selected_brain_model,
    list_local_ollama_models,
    set_selected_brain_model,
    transfer_knowledge_to_model,
)
from peer_comms import PeerMeshComms
from planner import get_scrape_roadmap, prioritize_umbrella_wave
from state_campaign import (
    assign_states_per_node,
    check_and_advance_state_campaign,
    ensure_state_next_batch,
    get_state_category_breakdown,
    init_india_state_campaigns,
    start_state_sweep,
)
from scraper_hook import run_scraper_engine
from seed_jobs import seed_cluster_jobs, seed_indian_mandal_jobs
from sidecar_supervisor import TlsSidecarSupervisor
from storage_tier import TieredStorageManager
from sync import PeerSyncManager
from taxonomy_explorer import discover_and_seed_new_taxonomies, sync_structured_taxonomy_tree
from train_own_llm import check_ml_environment, get_cluster_training_topology, launch_custom_model_training
from trainer_gpu import run_live_multi_epoch_training, train_fast_local_category_model
from voice_engine import check_voice_stack_status, synthesize_tts_audio, transcribe_stt_audio
from updater import build_signed_bundle, verify_and_apply_bundle


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

NODE_ID = int(os.getenv("NODE_ID", "1"))
HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8000"))
NODE_URL = os.getenv("NODE_URL", f"http://127.0.0.1:{PORT}").rstrip("/")
PEERS = [p.strip().rstrip("/") for p in os.getenv("PEERS", "").split(",") if p.strip()]
API_KEY = os.getenv("API_KEY", "dev-cluster-key").strip()
MACHINE_ROLE = os.getenv("MACHINE_ROLE", "auto")
UPS_MIN_BATTERY_PCT = int(os.getenv("UPS_MIN_BATTERY_PCT", "25"))
GOSSIP_INTERVAL_SEC = float(os.getenv("GOSSIP_INTERVAL_SEC", "5.0"))
MONITOR_INTERVAL_SEC = float(os.getenv("MONITOR_INTERVAL_SEC", "30.0"))
TLS_SIDECAR_PORT = int(os.getenv("TLS_SIDECAR_PORT", "5003"))
ENABLE_TLS_SIDECAR = os.getenv("ENABLE_TLS_SIDECAR", "1") == "1"
ENABLE_WIFI_DISCOVERY = os.getenv("ENABLE_WIFI_DISCOVERY", "1") == "1"
LIVE_SERVER_URL = os.getenv("LIVE_SERVER_URL", "")
MASTER_KEY = os.getenv("MASTER_KEY", "")
DB_PATH = os.getenv("DB_PATH") or str(BASE_DIR / "data" / f"cluster_node_{NODE_ID}.db")
VECTOR_DIR = os.getenv("VECTOR_DIR") or str(BASE_DIR / "vector_store" / f"node_{NODE_ID}")
TRAIN_DIR = os.getenv("TRAIN_DIR") or str(BASE_DIR / "training_data")


class HeartbeatBody(BaseModel):
    node_id: int
    node_url: str = ""
    status: str = "online"
    current_job_id: Optional[str] = None
    current_label: str = ""
    checkpoint: Dict[str, Any] = {}
    leads_per_min: float = 0.0
    total_leads: int = 0
    uptime_sec: float = 0.0
    sync_floor_ts: float = 0.0
    app_version: str = ""
    hardware: Dict[str, Any] = {}


class JoinBody(BaseModel):
    node_id: Optional[int] = None
    node_url: str
    mac_addr: str = ""
    device_class: str = "desktop-pc"
    gpu_name: str = ""
    gpu_vendor: str = "cpu"
    sync_floor_ts: float = 0.0
    app_version: str = ""
    capabilities: List[str] = []


class AssignBody(BaseModel):
    coordinator_id: int
    job: Dict[str, Any]


class SyncPushBody(BaseModel):
    from_node_id: int = 0
    jobs: List[Dict[str, Any]] = []
    leads: List[Dict[str, Any]] = []


class SeedRequestBody(BaseModel):
    countries: List[str] = ["IN", "US", "GB", "AU", "AE"]
    max_zones_per_country: int = 50
    max_categories: int = 0
    scope: str = "all"


class AiAskBody(BaseModel):
    question: str


class JarvisChatBody(BaseModel):
    message: str
    session_id: str = "default"


class DiscoverTaxonomyBody(BaseModel):
    country: str = "IN"
    max_zones: int = 20


class PrioritizeWaveBody(BaseModel):
    umbrella: str = "Software & Technology"
    country: str = "IN"
    max_cities: int = 12


class EpochTrainBody(BaseModel):
    epochs: int = 5


class AgentTalkBody(BaseModel):
    msg_uid: Optional[str] = None
    from_node_id: int
    to_node_id: int = 0
    topic: str = "coordination"
    message: str
    payload: Dict[str, Any] = {}
    created_at: Optional[float] = None


class QuickScrapeBody(BaseModel):
    category: str
    umbrella: str = "Software & Technology"
    country: str = "IN"
    max_cities: int = 8


class StartStateSweepBody(BaseModel):
    country: str = "IN"
    state_name: str = "Andhra Pradesh"
    include_all_google_categories: bool = True
    max_zones: int = 20
    max_categories: int = 0


class SelectModelBody(BaseModel):
    model_name: str


class TransferKnowledgeBody(BaseModel):
    base_model: Optional[str] = None
    target_alias: str = "jarvis-master-brain"


class StateLockModeBody(BaseModel):
    mode: str = "one_state_per_pc"


class PcLockBody(BaseModel):
    enabled: bool = True
    allowed_macs: Optional[List[str]] = None


class BuildGoldBody(BaseModel):
    min_quality: float = 45.0
    max_per_category: int = 300


class TrainOwnModelBody(BaseModel):
    base_model: str = "huihui_ai/Qwen2.5-3B-Instruct-abliterated"
    quant_type: str = "Q4_K_M"
    epochs: int = 2
    max_steps: int = 0
    dry_run: bool = False


class VoiceTtsBody(BaseModel):
    text: str
    voice: str = "bm_george"


class OtaUpdateBody(BaseModel):
    bundle_b64: str
    signature: str
    restart: bool = False


class ConnectPeerBody(BaseModel):
    peer_url: str = ""
    scan_lan: bool = False


class AdoptPeerBody(BaseModel):
    assigned_node_id: int
    coordinator_url: str
    peer_url: str = ""
    peers: List[str] = []


class TuneBody(BaseModel):
    perf_mode: str = "balanced"
    worker_slots: Optional[int] = None
    engine_concurrency: Optional[int] = None
    node_heap_mb: Optional[int] = None
    propagate: bool = True


class ClusterRuntime:
    def __init__(self) -> None:
        self.db = ClusterDB(DB_PATH)
        self.election = ClusterElectionState(NODE_ID, NODE_URL, PEERS)
        for p in self.db.list_peers():
            if p.get("node_url"):
                self.election.register_peer_url(p["node_url"])
        self.sync = PeerSyncManager(
            self.db,
            NODE_ID,
            API_KEY,
            live_server_url=LIVE_SERVER_URL,
            master_key=MASTER_KEY,
        )
        self.perf_mode: str = os.getenv("PERF_MODE", "work_safe")
        self.override_slots: Optional[int] = None
        self.override_concurrency: Optional[int] = None
        self.override_heap_mb: Optional[int] = None
        self.hw: Dict[str, Any] = self.sample_hw()

        is_mobile = self.hw.get("device_class") == "mobile-android"
        self.sidecar = TlsSidecarSupervisor(port=TLS_SIDECAR_PORT, enabled=bool(ENABLE_TLS_SIDECAR and not is_mobile))
        self.monitor_llm = LocalMonitorLLM(self.db, NODE_ID)
        self.vector_trainer = LocalVectorTrainer(self.db, VECTOR_DIR, TRAIN_DIR)
        self.storage = TieredStorageManager(self.db, BASE_DIR, archive_override=os.getenv("ARCHIVE_HDD_DIR", ""))
        self.knowledge = CurriculumKnowledgeTrainer(self.db, VECTOR_DIR, TRAIN_DIR)
        self.jarvis = JarvisBrain(self.db, self.vector_trainer, self.storage, NODE_ID, knowledge=self.knowledge)
        self.peer_comms = PeerMeshComms(self.db, NODE_ID, API_KEY)
        self._last_narrated_at: float = 0.0

        self.shutting_down = asyncio.Event()
        self.worker_stop_event = asyncio.Event()
        self.coordinator_lock = asyncio.Lock()
        self.active_jobs: Dict[str, Dict[str, Any]] = {}
        self.active_checkpoints: Dict[str, Dict[str, Any]] = {}
        self.active_tasks: Dict[str, asyncio.Task] = {}
        self.leads_timestamps: List[float] = []
        self.sse_queues: set[asyncio.Queue] = set()
        self.terminal_logs: List[Dict[str, Any]] = []
        self.bg_tasks: List[asyncio.Task] = []
        self._ota_pushed_at: Dict[str, float] = {}
        self.boot_sync_done = asyncio.Event()
        self.app_version: str = "boot"

        self.discovery = WifiAutoDiscovery(NODE_ID, NODE_URL, API_KEY, self._on_wifi_peer_discovered)

    def sample_hw(self) -> Dict[str, Any]:
        return get_hardware_telemetry(
            MACHINE_ROLE,
            UPS_MIN_BATTERY_PCT,
            perf_mode=self.perf_mode,
            override_slots=self.override_slots,
            override_concurrency=self.override_concurrency,
            override_heap_mb=self.override_heap_mb,
        )

    def emit_stream_event(self, event: Dict[str, Any]) -> None:
        ev = {**event, "ts": time.time()}
        if ev.get("type") == "log":
            self.terminal_logs.append(ev)
            self.terminal_logs = self.terminal_logs[-60:]
        for q in list(self.sse_queues):
            try:
                q.put_nowait(ev)
            except Exception:
                pass

    def narrate_proactively(self, text: str, kind: str = "brief", force: bool = False) -> None:
        now = time.time()
        if not force and (now - self._last_narrated_at) < 14.0:
            return
        self._last_narrated_at = now
        self.emit_stream_event({"type": "jarvis_speak", "text": str(text), "kind": kind})

    async def _adopt_colliding_peer(self, assigned_id: int, peer_url: str) -> None:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                await client.post(
                    f"{peer_url}/api/p2p/adopt",
                    json={"assigned_node_id": assigned_id, "coordinator_url": NODE_URL, "peer_url": peer_url, "peers": []},
                    headers={"X-API-Key": API_KEY},
                )
        except Exception:
            pass

    async def _on_wifi_peer_discovered(self, peer: Dict[str, Any]) -> None:
        nid = int(peer.get("node_id") or 0)
        url = str(peer.get("node_url") or "").rstrip("/")
        if nid <= 0 or not url or url == NODE_URL:
            return
        mac = str(peer.get("mac_addr") or "").upper()
        existing_peers = self.db.list_peers()
        match = next(
            (p for p in existing_peers if int(p.get("node_id") or 0) != NODE_ID and (p.get("node_url") == url or (mac and p.get("mac_addr") == mac))),
            None,
        )
        # Never allow a foreign LAN PC claiming NODE_ID=1 (or our own NODE_ID) to overwrite us!
        if nid == NODE_ID:
            assigned_id = int(match["node_id"]) if match else max(self.db.next_available_node_id(), max(self.election.peers.keys(), default=1) + 1)
            self.election.register_peer_url(url)
            self.db.upsert_peer(
                assigned_id,
                url,
                mac,
                str(peer.get("device_class") or "desktop-pc"),
                str(peer.get("gpu_name") or ""),
                str(peer.get("gpu_vendor") or "cpu"),
                list(peer.get("capabilities") or []),
            )
            self.election.record_heartbeat({"node_id": assigned_id, "node_url": url, "status": "online", "hardware": peer})
            self.emit_stream_event(
                {"type": "log", "text": f"[ID COLLISION GUARD] Reassigned PC ({url} · {peer.get('gpu_name')}) from ID #{nid} -> PC #{assigned_id}"}
            )
            if NODE_ID == 1:
                asyncio.create_task(self._adopt_colliding_peer(assigned_id, url))
            return

        already = any(p.get("node_url") == url for p in existing_peers)
        self.election.register_peer_url(url)
        self.db.upsert_peer(
            nid,
            url,
            mac,
            str(peer.get("device_class") or "desktop-pc"),
            str(peer.get("gpu_name") or ""),
            str(peer.get("gpu_vendor") or "cpu"),
            list(peer.get("capabilities") or []),
        )
        self.election.record_heartbeat({"node_id": nid, "node_url": url, "status": "online", "hardware": peer})
        if not already:
            self.emit_stream_event(
                {"type": "log", "text": f"[WIFI AUTO-JOIN] Discovered Node #{nid} ({peer.get('device_class')}) · MAC {peer.get('mac_addr')} · {url}"}
            )

    def current_leads_per_min(self) -> float:
        cutoff = time.time() - 60.0
        self.leads_timestamps = [t for t in self.leads_timestamps if t >= cutoff]
        return float(len(self.leads_timestamps))

    def build_self_status(self) -> Dict[str, Any]:
        status = "online"
        if self.shutting_down.is_set() or self.hw.get("should_emergency_drain"):
            status = "draining_ups"
        elif self.db.is_cluster_paused():
            status = "paused"
        active_list = list(self.active_jobs.values())
        label = ""
        if active_list:
            first = active_list[0]
            label = f"{first['country']} · {first['zone']} · {first['category']}" + (
                f" (+{len(active_list) - 1} more)" if len(active_list) > 1 else ""
            )
        first_id = active_list[0]["id"] if active_list else None
        return {
            "node_id": NODE_ID,
            "node_url": NODE_URL,
            "status": status,
            "current_job_id": first_id,
            "active_slots": len(active_list),
            "current_label": label,
            "checkpoint": self.active_checkpoints.get(first_id, {}) if first_id else {},
            "leads_per_min": self.current_leads_per_min(),
            "uptime_sec": round(time.time() - self.election.started_at, 1),
            "sidecar_healthy": self.sidecar.healthy,
            "sync_floor_ts": float(self.db.get_meta("sync_floor_ts", "0") or 0.0),
            "app_version": self.app_version,
            "hardware": self.hw,
        }


runtime: Optional[ClusterRuntime] = None


def verify_api_key(x_api_key: Optional[str]) -> None:
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid X-API-Key")


async def _register_with_seed_peers(rt: ClusterRuntime) -> None:
    peer_urls = rt.election.get_online_peer_urls()
    if not peer_urls:
        return
    join_payload = {
        "node_id": NODE_ID,
        "node_url": NODE_URL,
        "mac_addr": rt.hw.get("mac_addr", ""),
        "device_class": rt.hw.get("device_class", "desktop-pc"),
        "gpu_name": rt.hw.get("gpu_name", ""),
        "gpu_vendor": rt.hw.get("gpu_vendor", "cpu"),
        "sync_floor_ts": float(rt.db.get_meta("sync_floor_ts", "0") or 0.0),
        "app_version": rt.app_version,
        "capabilities": rt.hw.get("capabilities", []),
    }
    async with httpx.AsyncClient(timeout=3.0) as client:
        results = await asyncio.gather(
            *[client.post(f"{u}/api/p2p/join", json=join_payload, headers={"X-API-Key": API_KEY}) for u in peer_urls],
            return_exceptions=True,
        )
        for res in results:
            if isinstance(res, httpx.Response) and res.status_code == 200:
                try:
                    jdata = res.json()
                    p_floor = float(jdata.get("sync_floor_ts") or 0.0)
                    cur_floor = float(rt.db.get_meta("sync_floor_ts", "0") or 0.0)
                    if p_floor > cur_floor:
                        rt.db.set_meta("sync_floor_ts", str(p_floor))
                    for p in jdata.get("peers") or []:
                        if p.get("node_url") and int(p.get("node_id") or 0) != NODE_ID:
                            rt.election.register_peer_url(p["node_url"])
                except Exception:
                    pass


async def gossip_loop(rt: ClusterRuntime) -> None:
    while not rt.shutting_down.is_set():
        rt.hw = rt.sample_hw()
        rt.db.upsert_peer(
            NODE_ID,
            NODE_URL,
            rt.hw.get("mac_addr", ""),
            rt.hw.get("device_class", "desktop-pc"),
            rt.hw.get("gpu_name", ""),
            rt.hw.get("gpu_vendor", "cpu"),
            rt.hw.get("capabilities", []),
        )
        if rt.hw.get("should_emergency_drain") and rt.active_jobs:
            rt.worker_stop_event.set()
            rt.db.wal_checkpoint("FULL")

        hb = rt.build_self_status()
        rt.election.update_self(hb)
        peer_urls = rt.election.get_online_peer_urls()
        if peer_urls:
            async with httpx.AsyncClient(timeout=3.0) as client:
                await asyncio.gather(
                    *[client.post(f"{u}/api/p2p/heartbeat", json=hb, headers={"X-API-Key": API_KEY}) for u in peer_urls],
                    return_exceptions=True,
                )
        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=GOSSIP_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def coordinator_loop(rt: ClusterRuntime) -> None:
    try:
        await asyncio.wait_for(rt.boot_sync_done.wait(), timeout=20.0)
    except asyncio.TimeoutError:
        pass
    last_reconnect_probe = 0.0
    while not rt.shutting_down.is_set():
        try:
            if rt.election.am_i_coordinator():
                # Auto-reconnect & adopt offline known peers every 30s when Wi-Fi discovery is enabled
                now_probe = time.time()
                if ENABLE_WIFI_DISCOVERY and (now_probe - last_reconnect_probe) >= 30.0:
                    last_reconnect_probe = now_probe
                    online_urls = {str(p.get("node_url") or "").rstrip("/") for p in rt.election.get_online_nodes()}
                    offline_cands = [
                        p
                        for p in rt.db.list_peers()
                        if int(p.get("node_id") or 0) != NODE_ID
                        and str(p.get("node_url") or "").startswith("http")
                        and str(p.get("node_url") or "").rstrip("/") not in online_urls
                    ][:4]
                    if offline_cands:
                        async with httpx.AsyncClient(timeout=1.6) as pclient:
                            for cand in offline_cands:
                                p_url = str(cand["node_url"]).rstrip("/")
                                assigned_nid = int(cand["node_id"])
                                try:
                                    hr = await pclient.get(f"{p_url}/api/health")
                                    if hr.status_code == 200 and hr.json().get("ok"):
                                        hd = hr.json()
                                        peer_nid = int(hd.get("node_id") or 1)
                                        if peer_nid == NODE_ID and NODE_ID == 1:
                                            asyncio.create_task(rt._adopt_colliding_peer(assigned_nid, p_url))
                                        else:
                                            rt.election.record_heartbeat({
                                                "node_id": peer_nid if peer_nid != NODE_ID else assigned_nid,
                                                "node_url": p_url,
                                                "status": "online",
                                                "app_version": str(hd.get("app_version") or ""),
                                                "hardware": hd.get("hardware") or {},
                                            })
                                except Exception:
                                    pass
                # Automatic Wi-Fi OTA Version Sync FIRST (before assigning new jobs, 90s cooldown per peer)
                if rt.app_version and os.getenv("DISABLE_AUTO_WIFI_OTA", "0") != "1":
                    now_ota = time.time()
                    raw_mismatched = [
                        p
                        for p in rt.election.get_online_nodes()
                        if int(p.get("node_id") or 0) != NODE_ID
                        and str(p.get("app_version") or "").strip()
                        and str(p.get("app_version") or "").strip() != rt.app_version
                        and str(p.get("node_url") or "").strip()
                        and (now_ota - rt._ota_pushed_at.get(str(p.get("node_url") or "").strip().rstrip("/"), 0.0)) >= 90.0
                    ]
                    seen_ota_urls = set()
                    mismatched = []
                    for p in raw_mismatched:
                        u_norm = str(p.get("node_url") or "").strip().rstrip("/")
                        if u_norm not in seen_ota_urls:
                            seen_ota_urls.add(u_norm)
                            mismatched.append(p)
                    if mismatched:
                        blob, ver, sig = await asyncio.to_thread(build_signed_bundle, BASE_DIR, API_KEY)
                        b64 = base64.b64encode(blob).decode("ascii")
                        should_restart = os.getenv("DISABLE_OTA_SELF_RESTART", "0") != "1"
                        async with httpx.AsyncClient(timeout=25.0) as client:
                            async def _push_one_ota(p: Dict[str, Any]) -> None:
                                p_url = str(p.get("node_url") or "").strip().rstrip("/")
                                p_ver = str(p.get("app_version") or "").strip()
                                rt._ota_pushed_at[p_url] = now_ota
                                try:
                                    resp = await client.post(
                                        f"{p_url}/api/p2p/self-update",
                                        json={"bundle_b64": b64, "signature": sig, "restart": should_restart},
                                        headers={"X-API-Key": API_KEY},
                                    )
                                    if resp.status_code == 200:
                                        rt.emit_stream_event(
                                            {"type": "log", "text": f"[WIFI OTA AUTO-SYNC] Updated PC #{p.get('node_id')} ({p_ver} -> {ver})"}
                                        )
                                except Exception:
                                    pass

                            await asyncio.gather(*[_push_one_ota(p) for p in mismatched], return_exceptions=True)

                adv = await asyncio.to_thread(check_and_advance_state_campaign, rt.db, "IN")
                if adv.get("advanced"):
                    rt.narrate_proactively(
                        f"{adv['completed_state']} state sweep finished! Shifting all computers to {adv['next_state']} now.",
                        force=True,
                    )
                running = rt.db.get_running_jobs()
                dead_ids = rt.election.get_dead_worker_node_ids(running)
                if dead_ids:
                    unlocked = rt.db.unlock_stale_jobs(dead_ids)
                    if unlocked:
                        rt.emit_stream_event({"type": "log", "text": f"[FAILOVER] Reclaimed {len(unlocked)} interrupted jobs from Node(s) {dead_ids}"})
                        await rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), unlocked, [])

                if not rt.db.is_cluster_paused() and not rt.worker_stop_event.is_set():
                    lock_mode = rt.db.get_meta("state_lock_mode", "single_state")
                    active_camps = [c for c in rt.db.get_state_campaigns("IN") if c["status"] == "active"]
                    online_ids = [int(n["node_id"]) for n in rt.election.get_online_nodes()] or [NODE_ID]
                    node_state_map = assign_states_per_node(rt.db, online_ids, mode=lock_mode)
                    if active_camps:
                        for st_target in set(node_state_map.values()):
                            if st_target and not rt.worker_stop_event.is_set():
                                await asyncio.to_thread(ensure_state_next_batch, rt.db, st_target, "IN", 2)

                    dispatched: List[tuple[int, str, Dict[str, Any]]] = []
                    async with rt.coordinator_lock:
                        if not rt.db.is_cluster_paused() and not rt.worker_stop_event.is_set():
                            running_after = rt.db.get_running_jobs()
                            open_slots = rt.election.get_idle_healthy_nodes(running_after)
                            for node_info in open_slots:
                                target_nid = int(node_info["node_id"])
                                st_filter = node_state_map.get(target_nid, "") if lock_mode != "free" else ""
                                picks = rt.db.pick_next_pending_jobs(limit=1, state_filter=st_filter)
                                if not picks and st_filter and not active_camps:
                                    picks = rt.db.pick_next_pending_jobs(limit=1, state_filter="")
                                if not picks:
                                    continue
                                job = picks[0]
                                assigned = rt.db.assign_job_to_node(job["id"], target_nid)
                                if not assigned:
                                    continue
                                target_url = str(node_info.get("node_url") or "").rstrip("/")
                                dispatched.append((target_nid, target_url, assigned))

                    if dispatched and not rt.worker_stop_event.is_set():
                        async def _notify_worker(t_nid: int, t_url: str, job_row: Dict[str, Any]) -> None:
                            if t_nid != NODE_ID and t_url:
                                try:
                                    async with httpx.AsyncClient(timeout=3.5) as client:
                                        await client.post(
                                            f"{t_url}/api/p2p/assign",
                                            json={"coordinator_id": NODE_ID, "job": job_row},
                                            headers={"X-API-Key": API_KEY},
                                        )
                                except Exception:
                                    pass

                        await asyncio.gather(
                            *[_notify_worker(tnid, turl, row) for tnid, turl, row in dispatched],
                            return_exceptions=True,
                        )
                        await rt.sync.push_delta_to_peers(
                            rt.election.get_online_peer_urls(),
                            [row for _, _, row in dispatched],
                            [],
                        )
        except Exception:
            pass

        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=GOSSIP_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def _execute_single_job(rt: ClusterRuntime, job: Dict[str, Any]) -> None:
    jid = job["id"]
    rt.active_jobs[jid] = job
    try:
        ckpt = json.loads(job.get("checkpoint_json") or "{}")
    except Exception:
        ckpt = {}
    rt.active_checkpoints[jid] = ckpt
    rt.emit_stream_event(
        {"type": "log", "text": f"[DISPATCH] Node #{NODE_ID} -> {job['country']} · {job['zone']} · {job['category']}"}
    )

    async def save_checkpoint_fn(
        leads_batch: List[Dict[str, Any]],
        next_ckpt: Dict[str, Any],
        mark_status: Optional[str] = None,
    ) -> None:
        rt.active_checkpoints[jid] = next_ckpt
        added, updated_job, inserted_rows = rt.db.flush_batch_and_checkpoint(
            jid, NODE_ID, leads_batch, next_ckpt, mark_status=mark_status
        )
        now_t = time.time()
        if added > 0:
            rt.leads_timestamps.extend([now_t] * added)
            rt.emit_stream_event(
                {
                    "type": "lead_pulse",
                    "node_id": NODE_ID,
                    "country": job["country"],
                    "zone": job["zone"],
                    "category": job["category"],
                    "lat": job.get("lat") or 0.0,
                    "lng": job.get("lng") or 0.0,
                    "added": added,
                    "sample": (inserted_rows[0]["name"] if inserted_rows else job["zone"]),
                }
            )
            rt.emit_stream_event(
                {"type": "log", "text": f"[HARVEST +{added}] {job['country']} / {job['zone']} ({job['category']}) -> SQLite WAL + P2P Sync"}
            )
        if updated_job:
            rt.active_jobs[jid] = updated_job
        peers = rt.election.get_online_peer_urls()
        if updated_job or inserted_rows:
            asyncio.create_task(rt.sync.push_delta_to_peers(peers, [updated_job] if updated_job else [], inserted_rows))
        if inserted_rows:
            asyncio.create_task(rt.sync.forward_leads_to_cloud_uplink(inserted_rows, job))

    async def engine_status_fn(ev: Dict[str, Any]) -> None:
        eng = str(ev.get("engine") or "")
        cc = str(ev.get("country") or job["country"])
        st = str(ev.get("status") or "ok")
        cd = 120.0 if st == "rate_limited" else 0.0
        rt.db.record_engine_status(
            NODE_ID,
            cc,
            eng,
            st,
            leads_added=int(ev.get("leads") or 0),
            latency_ms=float(ev.get("ms") or 0.0),
            error_msg=str(ev.get("error") or ""),
            cooldown_sec=cd,
        )

    try:
        disabled_engines = rt.db.get_active_cooldown_engines(NODE_ID, job["country"])
        await run_scraper_engine(
            job,
            ckpt,
            save_checkpoint_fn,
            stop_event=rt.worker_stop_event,
            hw_profile=rt.hw,
            engine_status_fn=engine_status_fn,
            disabled_engines=disabled_engines,
            db=rt.db,
            interactive_ts=getattr(rt.jarvis, "last_interactive_ts", 0.0),
        )
    except Exception as exc:
        rt.db.flush_batch_and_checkpoint(
            jid, NODE_ID, [], rt.active_checkpoints.get(jid, {}), mark_status="failed", last_error=str(exc)
        )
    finally:
        rt.active_jobs.pop(jid, None)
        rt.active_checkpoints.pop(jid, None)
        rt.active_tasks.pop(jid, None)


async def worker_pool_loop(rt: ClusterRuntime) -> None:
    """Runs up to `rt.hw['worker_slots']` concurrent zone tasks simultaneously on System RAM."""
    try:
        await asyncio.wait_for(rt.boot_sync_done.wait(), timeout=20.0)
    except asyncio.TimeoutError:
        pass
    while not rt.shutting_down.is_set():
        try:
            for jid in [k for k, t in list(rt.active_tasks.items()) if t.done()]:
                rt.active_tasks.pop(jid, None)

            if rt.db.is_cluster_paused() or rt.hw.get("should_emergency_drain"):
                await asyncio.sleep(1.2)
                continue

            max_slots = max(1, int(rt.hw.get("worker_slots") or 1))
            if len(rt.active_tasks) < max_slots:
                rt.worker_stop_event.clear()
                assigned = rt.db.get_my_assigned_jobs(NODE_ID, limit=max_slots)
                for job in assigned:
                    if len(rt.active_tasks) >= max_slots:
                        break
                    if job["id"] not in rt.active_tasks:
                        rt.active_tasks[job["id"]] = asyncio.create_task(_execute_single_job(rt, job))
        except Exception:
            pass
        await asyncio.sleep(0.8)


async def _warmup_jarvis_model(rt: ClusterRuntime) -> None:
    model = get_selected_brain_model(rt.db, rt.hw)
    if not model or model == "none" or rt.hw.get("device_class") == "mobile-android":
        return
    try:
        # Strict 1-Model-Per-PC: unload all other models before warming up the active one
        await enforce_single_ollama_model(model)
        async with httpx.AsyncClient(timeout=20.0) as client:
            await client.post(
                f"{os.getenv('OLLAMA_URL', 'http://127.0.0.1:11434').rstrip('/')}/api/chat",
                json={
                    "model": model,
                    "stream": False,
                    "keep_alive": "30m",
                    "messages": [{"role": "user", "content": "Say OK"}],
                    "options": {"num_predict": 4},
                },
            )
            rt.emit_stream_event({"type": "log", "text": f"[1-MODEL WARMUP] Only '{model}' loaded in VRAM/RAM ({rt.hw.get('gpu_name')})"})
    except Exception:
        pass


async def llm_monitor_and_vector_loop(rt: ClusterRuntime) -> None:
    await asyncio.sleep(2.0)
    cycles = 0
    while not rt.shutting_down.is_set():
        cycles += 1
        try:
            nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
            summary = rt.db.get_summary()
            peer_urls = rt.election.get_online_peer_urls()

            if rt.election.am_i_coordinator():
                if (time.time() - getattr(rt.jarvis, "last_interactive_ts", 0.0)) >= 20.0:
                    # Enforce single Ollama model on this PC by reusing selected brain instead of double-loading 1.5b
                    active_model = get_selected_brain_model(rt.db, rt.hw)
                    eval_hw = {**rt.hw, "llm_model": active_model}
                    st = await rt.monitor_llm.evaluate_cluster(nodes, summary, eval_hw)
                    rt.emit_stream_event({"type": "log", "text": f"[LLM-MONITOR] {st.get('last_summary', '')}"})

            if (time.time() - getattr(rt.jarvis, "last_interactive_ts", 0.0)) >= 20.0:
                await rt.peer_comms.run_autonomous_peer_turn(
                    nodes, summary, rt.hw, peer_urls, emit_cb=rt.emit_stream_event
                )

            if rt.hw.get("can_vector_host") or NODE_ID == 1:
                if not rt.hw.get("thermal_throttled"):
                    idx_res = await rt.vector_trainer.index_pending_leads_and_train(limit=120)
                    newly_idx = int((idx_res or {}).get("newly_indexed") or 0)
                    vstats = rt.db.get_vector_stats()
                    vec_cnt = int(vstats.get("vector_indexed") or 0)
                    last_ep = rt.db.get_training_metrics(limit=1)
                    acc_note = f" (val accuracy {float(last_ep[0].get('val_acc') or 0):.1f}%)" if last_ep else ""
                    rt.db.set_training_stage(
                        "live_autolearn",
                        4,
                        "4. Live Auto-Training on Leads & Online Data",
                        "active",
                        100.0,
                        vec_cnt,
                        f"Active: {vec_cnt:,} lead vectors indexed{acc_note} & online category discovery ready.",
                    )
                    if newly_idx >= 25 or (cycles % 4 == 0 and not last_ep):
                        await run_live_multi_epoch_training(
                            rt.db,
                            Path(TRAIN_DIR),
                            epochs=5,
                            on_epoch_cb=lambda t: rt.emit_stream_event({"type": "training_tick", **t}),
                            hw=rt.hw,
                        )
        except Exception:
            pass

        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=MONITOR_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def email_enricher_loop(rt: ClusterRuntime) -> None:
    """Dedicated non-blocking async loop for website email/social enrichment (<= 8s/site, max 2 attempts/lead)."""
    await asyncio.sleep(6.0)
    while not rt.shutting_down.is_set():
        try:
            if not rt.db.is_cluster_paused() and not rt.hw.get("thermal_throttled"):
                res = await asyncio.to_thread(run_work_safe_email_enrichment, rt.db, 8, 3)
                unlocked = int((res or {}).get("emails_unlocked") or 0) + int((res or {}).get("socials_unlocked") or 0)
                if unlocked > 0:
                    rt.emit_stream_event(
                        {
                            "type": "log",
                            "text": f"[ENRICHER] Scanned {res.get('scanned', 0)} sites -> +{res.get('emails_unlocked', 0)} emails, +{res.get('socials_unlocked', 0)} socials",
                        }
                    )
        except Exception:
            pass
        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=25.0)
        except asyncio.TimeoutError:
            pass


async def periodic_maintenance_loop(rt: ClusterRuntime) -> None:
    ticks = 0
    while not rt.shutting_down.is_set():
        ticks += 1
        try:
            if ticks % 6 == 0:
                await rt.sync.pull_catchup_from_peers(rt.election.get_online_peer_urls())
            if ticks % 36 == 0 and (rt.hw.get("can_vector_host") or NODE_ID == 1):
                await asyncio.to_thread(rt.storage.archive_incremental_to_vault, 2000)
            if ticks % 60 == 0:
                rt.db.wal_checkpoint("PASSIVE")
        except Exception:
            pass
        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=5.0)
        except asyncio.TimeoutError:
            pass


async def _post_boot_sync_and_seed(rt: ClusterRuntime) -> None:
    """Runs taxonomy check, state init, bundle hash, and P2P catchup AFTER port :8000 is open."""
    try:
        try:
            _, ver, _ = await asyncio.to_thread(build_signed_bundle, BASE_DIR, API_KEY)
            rt.app_version = ver
        except Exception:
            rt.app_version = "dev"

        def _db_boot_prep() -> None:
            sync_all_google_categories_to_tree(rt.db)
            if not rt.db.get_state_campaigns("IN"):
                init_india_state_campaigns(rt.db)
            rt.db.reprioritize_pending_jobs_by_tier()
            if os.getenv("AUTO_SEED_ON_BOOT", "0") == "1" and NODE_ID == 1 and rt.db.get_summary()["jobs"]["total"] == 0:
                start_state_sweep(rt.db, country="IN", state_name="Andhra Pradesh", include_all_google_categories=True, max_zones=20, max_categories=0)

        await asyncio.to_thread(_db_boot_prep)
        await _register_with_seed_peers(rt)
        await rt.sync.pull_catchup_from_peers(rt.election.get_online_peer_urls())
    except Exception:
        pass
    finally:
        rt.boot_sync_done.set()


@asynccontextmanager
async def lifespan(app: FastAPI):
    global runtime
    rt = ClusterRuntime()
    runtime = rt
    rt.db.upsert_peer(
        NODE_ID,
        NODE_URL,
        rt.hw.get("mac_addr", ""),
        rt.hw.get("device_class", "desktop-pc"),
        rt.hw.get("gpu_name", ""),
        rt.hw.get("gpu_vendor", "cpu"),
        rt.hw.get("capabilities", []),
    )
    rt.election.update_self(rt.build_self_status())

    def handle_graceful_exit(*_args) -> None:
        rt.shutting_down.set()
        rt.worker_stop_event.set()

    for sig_name in ("SIGTERM", "SIGINT", "SIGBREAK"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            try:
                signal.signal(sig, handle_graceful_exit)
            except Exception:
                pass

    rt.bg_tasks = [
        asyncio.create_task(_post_boot_sync_and_seed(rt)),
        asyncio.create_task(gossip_loop(rt)),
        asyncio.create_task(coordinator_loop(rt)),
        asyncio.create_task(worker_pool_loop(rt)),
        asyncio.create_task(llm_monitor_and_vector_loop(rt)),
        asyncio.create_task(email_enricher_loop(rt)),
        asyncio.create_task(periodic_maintenance_loop(rt)),
        asyncio.create_task(_warmup_jarvis_model(rt)),
    ]
    if os.getenv("ENABLE_PRETRAIN_BOOT", "1") == "1" and (rt.hw.get("can_vector_host") or NODE_ID == 1):
        if not rt.db.get_training_stages():
            rt.bg_tasks.append(
                asyncio.create_task(
                    rt.knowledge.run_full_pretraining(
                        llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b",
                        log_cb=lambda m: rt.emit_stream_event({"type": "log", "text": m}),
                    )
                )
            )
    if ENABLE_WIFI_DISCOVERY:
        rt.bg_tasks.append(asyncio.create_task(rt.discovery.broadcast_loop(rt.shutting_down, lambda: rt.hw)))
        rt.bg_tasks.append(asyncio.create_task(rt.discovery.listen_loop(rt.shutting_down)))
    if rt.sidecar.enabled and os.getenv("SCRAPER_BRIDGE_MODE", "real") != "mock":
        rt.bg_tasks.append(asyncio.create_task(rt.sidecar.supervise_loop(rt.shutting_down)))

    try:
        yield
    finally:
        rt.shutting_down.set()
        rt.worker_stop_event.set()
        rt.sidecar.stop()
        for t in list(rt.active_tasks.values()) + rt.bg_tasks:
            t.cancel()
        await asyncio.gather(*list(rt.active_tasks.values()), *rt.bg_tasks, return_exceptions=True)
        rt.db.close()


app = FastAPI(title="Scraper Cyber-Command P2P Cluster", lifespan=lifespan)


def require_rt() -> ClusterRuntime:
    if runtime is None:
        raise HTTPException(status_code=503, detail="Cluster node starting")
    return runtime


@app.get("/", response_class=HTMLResponse)
async def dashboard_home() -> HTMLResponse:
    return HTMLResponse((BASE_DIR / "static" / "index.html").read_text(encoding="utf-8"))


@app.get("/favicon.ico")
async def favicon_blank() -> Response:
    return Response(status_code=204)


@app.get("/globe", response_class=HTMLResponse)
async def globe_page() -> HTMLResponse:
    return HTMLResponse((BASE_DIR / "static" / "globe_page.html").read_text(encoding="utf-8"))


_NO_STORE = {"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"}


@app.get("/static/core.js")
async def serve_core_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "core.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
        headers=_NO_STORE,
    )


@app.get("/static/core2d.js")
async def serve_core2d_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "core2d.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
        headers=_NO_STORE,
    )


@app.get("/static/globe.js")
async def serve_globe_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "globe.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
        headers=_NO_STORE,
    )


@app.get("/static/vendor/{asset_name}")
async def serve_vendor_asset(asset_name: str) -> FileResponse:
    allowed = {
        "globe.gl.min.js": "application/javascript",
        "earth-night.jpg": "image/jpeg",
        "earth-blue-marble.jpg": "image/jpeg",
        "three.min.js": "application/javascript",
    }
    if asset_name not in allowed:
        raise HTTPException(status_code=404, detail="Unknown vendor asset")
    asset_path = BASE_DIR / "static" / "vendor" / asset_name
    if not asset_path.exists():
        raise HTTPException(status_code=404, detail="Vendor asset missing on disk")
    return FileResponse(path=str(asset_path), media_type=allowed[asset_name])


@app.get("/static/jarvis.js")
async def serve_jarvis_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "jarvis.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
        headers=_NO_STORE,
    )


@app.get("/static/sfx.js")
async def serve_sfx_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "sfx.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
        headers=_NO_STORE,
    )


@app.get("/static/holo_stage.js")
async def serve_holo_stage_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "holo_stage.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
        headers=_NO_STORE,
    )


@app.get("/manifest.json")
async def pwa_manifest() -> JSONResponse:
    return JSONResponse(
        {
            "name": "Scraper Cyber Command",
            "short_name": "ScraperOps",
            "start_url": "/",
            "display": "standalone",
            "background_color": "#050914",
            "theme_color": "#10b981",
            "icons": [],
        }
    )


@app.get("/sw.js")
async def pwa_sw() -> PlainTextResponse:
    return PlainTextResponse("self.addEventListener('fetch', () => {});", media_type="application/javascript")


@app.get("/android/install.sh")
async def android_termux_installer(request: Request) -> PlainTextResponse:
    rt = require_rt()
    hub_host = request.headers.get("host") or f"{rt.hw.get('lan_ip', '127.0.0.1')}:{PORT}"
    hub_url = f"http://{hub_host}"
    script = f"""#!/data/data/com.termux/files/usr/bin/sh
echo "[Scraper Android Worker] Installing Python dependencies..."
pkg update -y >/dev/null 2>&1 || true
pkg install -y python clang curl >/dev/null 2>&1 || true
pip install -q httpx psutil
mkdir -p ~/scraper-worker && cd ~/scraper-worker
curl -s "{hub_url}/android/mobile_worker.py" -o mobile_worker.py
echo "[Scraper Android Worker] Connecting to cluster {hub_url}..."
python mobile_worker.py --hub "{hub_url}" --api-key "{API_KEY}"
"""
    return PlainTextResponse(script, media_type="text/x-shellscript")


@app.get("/android/mobile_worker.py")
async def serve_mobile_worker() -> PlainTextResponse:
    return PlainTextResponse((BASE_DIR / "mobile_worker.py").read_text(encoding="utf-8"), media_type="text/x-python")


@app.get("/api/stream")
async def sse_stream(request: Request) -> StreamingResponse:
    rt = require_rt()
    q: asyncio.Queue = asyncio.Queue(maxsize=100)
    rt.sse_queues.add(q)

    async def gen():
        try:
            for item in rt.terminal_logs[-12:]:
                yield f"data: {json.dumps(item)}\n\n"
            while not rt.shutting_down.is_set():
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=10.0)
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            rt.sse_queues.discard(q)

    return StreamingResponse(gen(), media_type="text/event-stream")


@app.get("/api/health")
async def health_check() -> Dict[str, Any]:
    rt = require_rt()
    return {
        "ok": True,
        "node_id": NODE_ID,
        "coordinator_id": rt.election.get_active_coordinator_id(),
        "sidecar_healthy": rt.sidecar.healthy,
        "wifi_discovered_beacons": rt.discovery.discovered_count,
        "app_version": rt.app_version,
        "hardware": rt.hw,
    }


@app.get("/api/cluster/status")
async def cluster_status() -> Dict[str, Any]:
    rt = require_rt()
    rt.election.update_self(rt.build_self_status())
    return {
        "ok": True,
        "self_node_id": NODE_ID,
        "coordinator_id": rt.election.get_active_coordinator_id(),
        "perf_mode": rt.perf_mode,
        "app_version": rt.app_version,
        "nodes": rt.election.get_all_nodes_snapshot(rt.db.list_peers()),
        "summary": rt.db.get_summary(),
        "engine_matrix": rt.db.get_engine_matrix(),
        "llm_monitor": rt.monitor_llm.last_status,
        "llm_events": rt.db.get_recent_llm_events(limit=8),
        "vector_trainer": rt.vector_trainer.get_stats(),
        "training_stages": rt.db.get_training_stages(),
        "geo_universe": rt.db.get_geo_universe_summary(),
        "storage": rt.storage.get_status(),
        "district_estimates": estimate_district_completeness(rt.db)[:14],
        "discovered_taxonomies": rt.db.list_discovered_taxonomies(limit=15),
        "taxonomy_tree": rt.db.get_structured_taxonomy_tree(),
        "online_learnings": rt.db.get_online_learnings(limit=12),
        "training_metrics": rt.db.get_training_metrics(limit=25),
        "p2p_dialogue": rt.db.get_p2p_dialogue(limit=25),
        "state_campaigns": rt.db.get_state_campaigns("IN"),
        "state_lock_mode": rt.db.get_meta("state_lock_mode", "single_state"),
        "pc_lock_enabled": rt.db.get_meta("pc_lock_enabled", "0") == "1",
        "node_state_map": assign_states_per_node(
            rt.db,
            [int(n["node_id"]) for n in rt.election.get_all_nodes_snapshot(rt.db.list_peers()) if n.get("status") == "online"] or [NODE_ID],
            mode=rt.db.get_meta("state_lock_mode", "single_state"),
        ),
        "recent_leads": rt.db.get_recent_structured_leads(limit=12),
        "active_category_breakdown": get_state_category_breakdown(
            rt.db,
            "IN",
            next((c["state_name"] for c in rt.db.get_state_campaigns("IN") if c["status"] == "active"), "Andhra Pradesh"),
        ),
        "running_jobs": [
            {k: j.get(k) for k in ("state", "district", "zone", "category", "country", "assigned_node_id", "leads_found", "lat", "lng", "checkpoint_json")}
            for j in rt.db.get_running_jobs()[:12]
        ],
        "selected_brain": get_selected_brain_model(rt.db, rt.hw),
        "roadmap": get_scrape_roadmap(rt.db),
        "sync": rt.sync.stats,
        "terminal_logs": rt.terminal_logs[-20:],
    }


@app.post("/api/cluster/tune")
async def tune_cluster(body: TuneBody) -> Dict[str, Any]:
    rt = require_rt()
    rt.perf_mode = body.perf_mode
    rt.override_slots = body.worker_slots
    rt.override_concurrency = body.engine_concurrency
    rt.override_heap_mb = body.node_heap_mb
    rt.hw = rt.sample_hw()
    rt.emit_stream_event(
        {"type": "log", "text": f"[TUNER] Node #{NODE_ID} switched to '{rt.perf_mode}' (slots={rt.hw['worker_slots']}, conc={rt.hw['engine_concurrency']}, heap={rt.hw['node_heap_mb']}MB)"}
    )
    if body.propagate:
        async with httpx.AsyncClient(timeout=3.0) as client:
            await asyncio.gather(
                *[
                    client.post(
                        f"{u}/api/cluster/tune",
                        json={**body.model_dump(), "propagate": False},
                    )
                    for u in rt.election.get_online_peer_urls()
                ],
                return_exceptions=True,
            )
    return {"ok": True, "hardware": rt.hw}


@app.post("/api/p2p/join")
async def join_cluster(body: JoinBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    clean_url = str(body.node_url or "").strip().rstrip("/")
    clean_mac = str(body.mac_addr or "").strip().upper()
    if rt.db.get_meta("pc_lock_enabled", "0") == "1":
        known_macs = {str(p.get("mac_addr") or "").strip().upper() for p in rt.db.list_peers() if p.get("mac_addr")}
        extra_allowed = {m.strip().upper() for m in rt.db.get_meta("allowed_pc_macs", "").split(",") if m.strip()}
        if clean_mac not in (known_macs | extra_allowed):
            raise HTTPException(status_code=403, detail=f"PC-Lock enabled: MAC '{clean_mac}' is not in approved PCs")
    assigned_id = int(body.node_id) if body.node_id and int(body.node_id) > 0 else 0
    if assigned_id <= 0:
        existing_peers = rt.db.list_peers()
        match = next(
            (p for p in existing_peers if (clean_url and p.get("node_url") == clean_url) or (body.mac_addr and p.get("mac_addr") == body.mac_addr)),
            None,
        )
        if match:
            assigned_id = int(match["node_id"])
        else:
            live_max = max(rt.election.peers.keys(), default=1) + 1
            assigned_id = max(rt.db.next_available_node_id(), live_max)
    rt.election.register_peer_url(clean_url)
    rt.db.upsert_peer(
        assigned_id,
        body.node_url,
        body.mac_addr,
        body.device_class,
        body.gpu_name,
        body.gpu_vendor,
        body.capabilities,
    )
    rt.election.record_heartbeat(
        {
            "node_id": assigned_id,
            "node_url": body.node_url,
            "status": "online",
            "app_version": body.app_version,
            "hardware": {
                "mac_addr": body.mac_addr,
                "device_class": body.device_class,
                "machine_role": body.device_class,
                "gpu_name": body.gpu_name,
                "gpu_vendor": body.gpu_vendor,
                "capabilities": body.capabilities,
            },
        }
    )
    self_floor = float(rt.db.get_meta("sync_floor_ts", "0") or 0.0)
    if float(body.sync_floor_ts or 0.0) > self_floor and assigned_id == 1:
        self_floor = float(body.sync_floor_ts)
        rt.db.set_meta("sync_floor_ts", str(self_floor))
    return {
        "ok": True,
        "assigned_node_id": assigned_id,
        "coordinator_id": rt.election.get_active_coordinator_id(),
        "sync_floor_ts": self_floor,
        "peers": rt.db.list_peers(),
    }


@app.post("/api/p2p/wake/{target_node_id}")
async def wake_peer(target_node_id: int) -> Dict[str, Any]:
    rt = require_rt()
    peers = {int(p["node_id"]): p for p in rt.db.list_peers()}
    target = peers.get(int(target_node_id))
    if not target or not target.get("mac_addr"):
        raise HTTPException(status_code=404, detail="Target peer MAC address not registered yet.")
    sent = send_wake_on_lan(target["mac_addr"])
    return {"ok": sent, "node_id": target_node_id, "mac_addr": target["mac_addr"]}


def _schedule_clean_restart(delay_sec: float = 0.9) -> None:
    """Detaches a delayed uvicorn restart before terminating current PID (zero timeout.exe console hang on Windows)."""
    async def _restart_task() -> None:
        await asyncio.sleep(delay_sec)
        try:
            if os.name == "nt":
                relaunch_code = (
                    "import subprocess, time; time.sleep(2.2); "
                    f"subprocess.Popen([{sys.executable!r}, '-m', 'uvicorn', 'node:app', '--host', {HOST!r}, '--port', '{PORT}'], cwd={str(BASE_DIR)!r})"
                )
                flags = getattr(subprocess, "DETACHED_PROCESS", 0x00000008) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
                subprocess.Popen([sys.executable, "-c", relaunch_code], cwd=str(BASE_DIR), creationflags=flags)
        except Exception:
            pass
        os.kill(os.getpid(), signal.SIGTERM)

    asyncio.create_task(_restart_task())


@app.post("/api/p2p/adopt")
async def adopt_peer_node(body: AdoptPeerBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """Reconfigures an isolated PC onto its assigned cluster NODE_ID and joins the coordinator cleanly."""
    verify_api_key(x_api_key)
    rt = require_rt()
    if NODE_ID == 1:
        raise HTTPException(status_code=403, detail="Main Coordinator PC #1 cannot be adopted/demoted by another peer.")
    new_nid = max(2, int(body.assigned_node_id))
    coord_url = str(body.coordinator_url or "").strip().rstrip("/")
    self_url = str(body.peer_url or NODE_URL or "").strip().rstrip("/")
    if self_url.startswith("http://127.0.0.1") or self_url.startswith("http://localhost"):
        lan_ip = str(rt.hw.get("lan_ip") or "").strip()
        if lan_ip and lan_ip != "127.0.0.1":
            self_url = f"http://{lan_ip}:{PORT}"
    peer_set = {u.strip().rstrip("/") for u in ([coord_url] + list(body.peers or [])) if u and u.strip() and u.strip().rstrip("/") != self_url}

    env_path = BASE_DIR / ".env"
    existing_lines = env_path.read_text(encoding="utf-8-sig", errors="ignore").splitlines() if env_path.exists() else []
    overrides = {
        "NODE_ID": str(new_nid),
        "NODE_URL": self_url,
        "PEERS": ",".join(sorted(peer_set)),
        "PERF_MODE": "balanced" if rt.hw.get("device_class") != "mobile-android" else "work_safe",
        "AUTO_SEED_ON_BOOT": "0",
    }
    seen_keys = set()
    new_lines = []
    for ln in existing_lines:
        if "=" in ln and not ln.strip().startswith("#"):
            k = ln.split("=", 1)[0].strip()
            if k in overrides:
                new_lines.append(f"{k}={overrides[k]}")
                seen_keys.add(k)
                continue
        new_lines.append(ln)
    for k, v in overrides.items():
        if k not in seen_keys:
            new_lines.append(f"{k}={v}")
    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")

    rt.election.register_peer_url(coord_url)
    for u in peer_set:
        rt.election.register_peer_url(u)
    if new_nid != NODE_ID:
        # Clear any accidental isolated bootstrap seed (e.g., 5-cat Delhi) before pulling Coordinator's active AP sweep
        with rt.db._lock:
            rt.db._conn.execute("DELETE FROM scrape_jobs WHERE status IN ('pending', 'failed')")
            rt.db._conn.commit()
    await rt.peer_comms.broadcast_agent_note(
        list(peer_set),
        1,
        "mesh_join",
        f"PC #{new_nid} ({rt.hw.get('gpu_name') or rt.hw.get('device_class')}) adopted by Main PC Commander — ready to share active state zones!",
        emit_cb=rt.emit_stream_event,
    )
    rt.emit_stream_event({"type": "log", "text": f"[ADOPT] Adopted into cluster at {coord_url} as PC #{new_nid} — rebooting node cleanly..."})

    if new_nid != NODE_ID and os.getenv("DISABLE_ADOPT_SELF_RESTART", "0") != "1":
        _schedule_clean_restart(0.9)
    return {"ok": True, "assigned_node_id": new_nid, "coordinator_url": coord_url, "self_url": self_url, "restarting": new_nid != NODE_ID}


@app.post("/api/p2p/connect-peer")
async def connect_peer_live(body: ConnectPeerBody) -> Dict[str, Any]:
    """Connects (or scans LAN for) another PC running :8000 and adopts it into this live mesh."""
    rt = require_rt()

    targets: List[str] = []
    raw_u = str(body.peer_url or "").strip().rstrip("/")
    if raw_u:
        if not raw_u.startswith("http://") and not raw_u.startswith("https://"):
            raw_u = f"http://{raw_u}"
        if ":" not in raw_u.split("//", 1)[-1]:
            raw_u = f"{raw_u}:8000"
        targets.append(raw_u)

    if body.scan_lan or not targets:
        lan_ip = str(rt.hw.get("lan_ip") or "")
        parts = lan_ip.split(".")
        if len(parts) == 4 and parts[0] != "127":
            prefix = ".".join(parts[:3])
            cands = [f"http://{prefix}.{i}:8000" for i in range(1, 255) if f"{prefix}.{i}" != lan_ip]

            async def _probe_one(client: httpx.AsyncClient, u: str) -> Optional[str]:
                try:
                    r = await client.get(f"{u}/api/health")
                    if r.status_code == 200 and r.json().get("ok"):
                        return u
                except Exception:
                    return None
                return None

            async with httpx.AsyncClient(timeout=0.7) as client:
                resps = await asyncio.gather(*[_probe_one(client, u) for u in cands], return_exceptions=True)
            for u in resps:
                if isinstance(u, str) and u not in targets and u != NODE_URL:
                    targets.append(u)

    linked: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []
    existing_peers = rt.db.list_peers()
    all_peer_urls = [str(p.get("node_url") or "").rstrip("/") for p in existing_peers if p.get("node_url")]

    async with httpx.AsyncClient(timeout=5.0) as client:
        for t_url in targets:
            try:
                hr = await client.get(f"{t_url}/api/health")
                if hr.status_code != 200:
                    errors.append({"url": t_url, "error": f"HTTP {hr.status_code}"})
                    continue
                hd = hr.json()
                hw = hd.get("hardware") or {}
                cur_nid = int(hd.get("node_id") or 1)
                mac = str(hw.get("mac_addr") or "").upper()
                match = next((p for p in rt.db.list_peers() if p.get("node_url") == t_url or (mac and p.get("mac_addr") == mac)), None)
                if match and int(match["node_id"]) != NODE_ID:
                    assigned_id = int(match["node_id"])
                else:
                    assigned_id = max(rt.db.next_available_node_id(), max(rt.election.peers.keys(), default=1) + 1)

                rt.election.register_peer_url(t_url)
                rt.db.upsert_peer(
                    assigned_id,
                    t_url,
                    mac,
                    str(hw.get("device_class") or "desktop-pc"),
                    str(hw.get("gpu_name") or ""),
                    str(hw.get("gpu_vendor") or "cpu"),
                    list(hw.get("capabilities") or []),
                )
                rt.election.record_heartbeat({
                    "node_id": assigned_id,
                    "node_url": t_url,
                    "status": "online",
                    "app_version": str(hd.get("app_version") or ""),
                    "hardware": hw,
                })
                adopt_res = None
                try:
                    ar = await client.post(
                        f"{t_url}/api/p2p/adopt",
                        json={
                            "assigned_node_id": assigned_id,
                            "coordinator_url": NODE_URL,
                            "peer_url": t_url,
                            "peers": all_peer_urls,
                        },
                        headers={"X-API-Key": API_KEY},
                    )
                    if ar.status_code == 200:
                        adopt_res = ar.json()
                except Exception as exc:
                    adopt_res = {"warning": str(exc)}
                linked.append({"node_id": assigned_id, "url": t_url, "gpu": hw.get("gpu_name"), "adopt": adopt_res})
                rt.emit_stream_event({"type": "log", "text": f"[LAN LINK] Connected PC #{assigned_id} ({hw.get('gpu_name') or t_url}) cleanly!"})
            except Exception as exc:
                errors.append({"url": t_url, "error": str(exc)})

    return {"ok": True, "scanned_targets": len(targets), "linked": linked, "errors": errors}


@app.get("/api/p2p/diagnose-lan")
async def diagnose_lan_connectivity() -> Dict[str, Any]:
    """Diagnoses physical Wi-Fi NIC, UDP discovery beacons, virtual-NIC isolation, and peer TCP reachability."""
    rt = require_rt()
    net = await asyncio.to_thread(detect_lan_network_info)
    peers = [p for p in rt.db.list_peers() if int(p.get("node_id") or 0) != NODE_ID]

    async def _probe_peer(client: httpx.AsyncClient, p: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        p_url = str(p.get("node_url") or "").strip().rstrip("/")
        if not p_url:
            return None
        t0 = time.perf_counter()
        try:
            r = await client.get(f"{p_url}/api/health")
            ms = round((time.perf_counter() - t0) * 1000.0, 1)
            hd = r.json() if r.status_code == 200 else {}
            return {
                "node_id": p.get("node_id"),
                "url": p_url,
                "reachable": r.status_code == 200,
                "latency_ms": ms,
                "peer_node_id": hd.get("node_id"),
                "peer_app_version": hd.get("app_version"),
                "hint": "Connected cleanly over Wi-Fi!" if r.status_code == 200 else f"HTTP {r.status_code}",
            }
        except Exception as exc:
            return {
                "node_id": p.get("node_id"),
                "url": p_url,
                "reachable": False,
                "error": type(exc).__name__,
                "hint": "Port 8000 unreachable: verify PC is awake, J.A.R.V.I.S. server is running, Firewall allows python.exe/port 8000 (Private Wi-Fi), and Router AP Isolation is OFF.",
            }

    async with httpx.AsyncClient(timeout=1.5) as client:
        res_list = await asyncio.gather(*[_probe_peer(client, p) for p in peers], return_exceptions=True)
    checks = [r for r in res_list if isinstance(r, dict)]
    return {
        "ok": True,
        "self_node_id": NODE_ID,
        "self_node_url": NODE_URL,
        "network": net,
        "udp_discovered_count": rt.discovery.discovered_count,
        "peer_checks": checks,
    }


@app.post("/api/p2p/heartbeat")
async def receive_heartbeat(body: HeartbeatBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    req_url = str(body.node_url or "").strip().rstrip("/")
    if int(body.node_id) == NODE_ID and req_url and req_url != NODE_URL:
        raise HTTPException(status_code=409, detail=f"Node ID #{NODE_ID} collision from {req_url}; use /api/p2p/join.")
    rt.election.record_heartbeat(body.model_dump())
    hw = body.hardware or {}
    rt.db.upsert_peer(
        body.node_id,
        body.node_url,
        str(hw.get("mac_addr") or ""),
        str(hw.get("device_class") or hw.get("machine_role") or "desktop-pc"),
        str(hw.get("gpu_name") or ""),
        str(hw.get("gpu_vendor") or "cpu"),
        list(hw.get("capabilities") or []),
    )
    self_floor = float(rt.db.get_meta("sync_floor_ts", "0") or 0.0)
    if int(body.node_id) == 1 and float(body.sync_floor_ts or 0.0) > self_floor:
        self_floor = float(body.sync_floor_ts)
        rt.db.set_meta("sync_floor_ts", str(self_floor))
    return {
        "ok": True,
        "ack_from": NODE_ID,
        "coordinator_id": rt.election.get_active_coordinator_id(),
        "sync_floor_ts": self_floor,
    }


@app.post("/api/p2p/assign")
async def receive_assignment(body: AssignBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    saved = rt.db.force_accept_assignment(body.job, NODE_ID)
    return {"ok": True, "node_id": NODE_ID, "job_id": saved.get("id")}


@app.post("/api/p2p/agent-talk")
async def receive_agent_talk(body: AgentTalkBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    saved = rt.db.record_p2p_dialogue(
        from_node_id=body.from_node_id,
        to_node_id=body.to_node_id,
        topic=body.topic,
        message=body.message,
        payload=body.payload,
        msg_uid=body.msg_uid,
        created_at=body.created_at,
    )
    rt.emit_stream_event({"type": "p2p_msg", **saved})
    return {"ok": True, **saved}


@app.get("/api/p2p/dialogue")
async def list_p2p_dialogue(limit: int = Query(default=25)) -> Dict[str, Any]:
    rt = require_rt()
    return {"ok": True, "dialogue": rt.db.get_p2p_dialogue(limit=limit)}


@app.post("/api/sync/push")
async def sync_push(body: SyncPushBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    mj, ml = rt.db.merge_sync_deltas(body.jobs, body.leads)
    return {"ok": True, "merged_jobs": mj, "merged_leads": ml}


@app.get("/api/sync/pull")
async def sync_pull(
    since: float = Query(default=0.0),
    limit: int = Query(default=1000, le=2000),
    x_api_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    return {"ok": True, **rt.db.get_deltas_since(since, limit=limit)}


@app.post("/api/cluster/pause")
async def pause_cluster(propagate: int = Query(default=1)) -> Dict[str, Any]:
    rt = require_rt()
    rt.db.set_meta("cluster_paused", "1")
    rt.worker_stop_event.set()
    if propagate:
        async with httpx.AsyncClient(timeout=3.0) as client:
            await asyncio.gather(
                *[client.post(f"{u}/api/cluster/pause?propagate=0") for u in rt.election.get_online_peer_urls()],
                return_exceptions=True,
            )
    return {"ok": True, "cluster_paused": True}


@app.post("/api/cluster/resume")
async def resume_cluster(propagate: int = Query(default=1)) -> Dict[str, Any]:
    rt = require_rt()
    rt.db.set_meta("cluster_paused", "0")
    rt.worker_stop_event.clear()
    if propagate:
        async with httpx.AsyncClient(timeout=3.0) as client:
            await asyncio.gather(
                *[client.post(f"{u}/api/cluster/resume?propagate=0") for u in rt.election.get_online_peer_urls()],
                return_exceptions=True,
            )
    return {"ok": True, "cluster_paused": False}


@app.post("/api/cluster/retry-failed")
async def retry_failed() -> Dict[str, Any]:
    rt = require_rt()
    count = rt.db.retry_failed_jobs()
    if count > 0:
        deltas = rt.db.get_deltas_since(now_epoch() - 5.0, limit=500)
        await rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], [])
    return {"ok": True, "retried": count}


@app.post("/api/cluster/seed")
async def trigger_seed(body: SeedRequestBody) -> Dict[str, Any]:
    rt = require_rt()
    res = await asyncio.to_thread(
        seed_cluster_jobs,
        rt.db,
        body.countries,
        body.max_zones_per_country,
        body.max_categories,
        body.scope,
    )
    deltas = rt.db.get_deltas_since(now_epoch() - 60.0, limit=1000)
    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
    return res


@app.post("/api/ai/ask")
async def ai_ask_vectors(body: AiAskBody) -> Dict[str, Any]:
    rt = require_rt()
    return await rt.vector_trainer.ask_rag(body.question, model=rt.hw.get("llm_model") or "qwen2.5:1.5b")


@app.post("/api/ai/train-now")
async def ai_train_now() -> Dict[str, Any]:
    rt = require_rt()
    pre_res = await rt.knowledge.run_full_pretraining(
        llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b",
        log_cb=lambda m: rt.emit_stream_event({"type": "log", "text": m}),
    )
    idx_res = await rt.vector_trainer.index_pending_leads_and_train(limit=500)
    epoch_res = await run_live_multi_epoch_training(
        rt.db,
        Path(TRAIN_DIR),
        epochs=5,
        on_epoch_cb=lambda t: rt.emit_stream_event({"type": "training_tick", **t}),
        hw=rt.hw,
    )
    clf_res = await asyncio.to_thread(train_fast_local_category_model, Path(TRAIN_DIR), 5)
    mon_res = await rt.monitor_llm.evaluate_cluster(
        rt.election.get_all_nodes_snapshot(rt.db.list_peers()), rt.db.get_summary(), rt.hw
    )
    return {
        "ok": True,
        "pretrain": pre_res,
        "vector_trainer": idx_res,
        "epoch_training": epoch_res,
        "classifier_model": clf_res,
        "monitor": mon_res,
    }


@app.post("/api/ai/run-epoch-training")
async def ai_run_epoch_training(body: Optional[EpochTrainBody] = None) -> Dict[str, Any]:
    rt = require_rt()
    ep_count = body.epochs if body else 5
    res = await run_live_multi_epoch_training(
        rt.db,
        Path(TRAIN_DIR),
        epochs=max(1, min(12, ep_count)),
        on_epoch_cb=lambda t: rt.emit_stream_event(
            {"type": "training_tick", **t}
        ),
        hw=rt.hw,
    )
    if res.get("ok"):
        rt.emit_stream_event(
            {
                "type": "log",
                "text": f"[LIVE TRAINING] Finished {res['epochs_completed']} epochs -> Val Accuracy {res['final_val_acc']}% (Loss {res['final_loss']}) on {res['backend']}",
            }
        )
        rt.narrate_proactively(
            f"Epoch training complete across {res['samples_trained']} samples. Accuracy reached {res['final_val_acc']}%.",
            force=True,
        )
    return res


@app.post("/api/planner/quick-scrape")
async def planner_quick_scrape_route(body: QuickScrapeBody) -> Dict[str, Any]:
    rt = require_rt()
    from planner import INDIA_PRIORITY_TECH_AND_METRO_HUBS
    from db import make_job_id
    cc = body.country.upper()
    batch = []
    if cc == "IN":
        for idx, (city, state, lat, lng) in enumerate(INDIA_PRIORITY_TECH_AND_METRO_HUBS[: body.max_cities]):
            batch.append(
                {
                    "id": make_job_id("IN", state, city, body.category),
                    "country": "IN",
                    "state": state,
                    "district": city,
                    "zone": city,
                    "lat": lat,
                    "lng": lng,
                    "radius_km": 4.0,
                    "category": body.category,
                    "subcategories": [body.category],
                    "priority": 1 + idx,
                }
            )
    inserted = rt.db.seed_jobs_bulk(batch) if batch else 0
    deltas = rt.db.get_deltas_since(now_epoch() - 20.0, limit=300)
    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
    rt.narrate_proactively(f"Launched {body.category} across {len(batch)} priority Indian hubs right now.", force=True)
    return {"ok": True, "category": body.category, "inserted": inserted}


@app.get("/api/taxonomy/tree")
async def get_taxonomy_tree_route() -> Dict[str, Any]:
    rt = require_rt()
    if rt.db.get_structured_taxonomy_tree().get("sub_categories_count", 0) < 60:
        sync_all_google_categories_to_tree(rt.db)
    if not rt.db.get_state_campaigns("IN"):
        init_india_state_campaigns(rt.db)
    try:
        sync_all_google_categories_to_tree(rt.db)
        rt.db.reprioritize_pending_jobs_by_tier()
    except Exception:
        pass
    return {"ok": True, **rt.db.get_structured_taxonomy_tree()}


@app.get("/api/planner/roadmap")
async def planner_roadmap_route() -> Dict[str, Any]:
    rt = require_rt()
    return get_scrape_roadmap(rt.db)


@app.post("/api/planner/prioritize")
async def planner_prioritize_route(body: PrioritizeWaveBody) -> Dict[str, Any]:
    rt = require_rt()
    if rt.db.get_structured_taxonomy_tree().get("sub_categories_count", 0) < 60:
        sync_all_google_categories_to_tree(rt.db)
    if not rt.db.get_state_campaigns("IN"):
        init_india_state_campaigns(rt.db)
    try:
        sync_all_google_categories_to_tree(rt.db)
        rt.db.reprioritize_pending_jobs_by_tier()
    except Exception:
        pass
    res = await asyncio.to_thread(prioritize_umbrella_wave, rt.db, body.umbrella, body.country, body.max_cities)
    deltas = rt.db.get_deltas_since(now_epoch() - 20.0, limit=500)
    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
    rt.emit_stream_event(
        {
            "type": "log",
            "text": f"[ROADMAP PRIORITY] Queued {res.get('inserted_priority_jobs', 0)} jobs for Umbrella '{body.umbrella}' across {body.country} priority hubs!",
        }
    )
    return res


@app.post("/api/ai/pretrain-now")
async def ai_pretrain_now() -> Dict[str, Any]:
    rt = require_rt()
    return await rt.knowledge.run_full_pretraining(
        llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b",
        log_cb=lambda m: rt.emit_stream_event({"type": "log", "text": m}),
    )


@app.get("/api/ai/training-status")
async def ai_training_status() -> Dict[str, Any]:
    rt = require_rt()
    return {
        "ok": True,
        "stages": rt.db.get_training_stages(),
        "geo_universe": rt.db.get_geo_universe_summary(),
        "vectors": rt.vector_trainer.get_stats(),
    }


@app.post("/api/cluster/seed-mandals")
async def seed_mandals_route(state: str = Query(default=""), max_mandals: int = Query(default=120)) -> Dict[str, Any]:
    rt = require_rt()
    if rt.db.get_geo_universe_summary()["total_hubs"] == 0:
        await rt.knowledge.run_full_pretraining(llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b")
    res = await asyncio.to_thread(seed_indian_mandal_jobs, rt.db, state, max_mandals)
    deltas = rt.db.get_deltas_since(now_epoch() - 20.0, limit=1000)
    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
    rt.emit_stream_event({"type": "log", "text": f"[MANDALS & VILLAGES] Queued {res.get('inserted_new_jobs', 0)} jobs covering {res.get('mandals_queued', 0)} rural hubs!"})
    return res


@app.get("/api/leads/export.csv")
async def export_csv(
    country: str = Query(default=""),
    state: str = Query(default=""),
    category: str = Query(default=""),
    min_quality: float = Query(default=0.0),
    verified_only: bool = Query(default=False),
) -> PlainTextResponse:
    rt = require_rt()
    csv_text = rt.db.export_leads_csv(
        country=country,
        state=state,
        category=category,
        min_quality=min_quality,
        verified_only=verified_only,
    )
    tag = "_".join(x for x in (country.upper() or "ALL", state.replace(" ", "_"), category.replace(" ", "_")) if x)
    fname = f"scraper_cluster_{tag}_leads.csv"
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.post("/api/cluster/reprioritize-tiers")
async def reprioritize_tiers_route(rescore_leads: bool = Query(default=True)) -> Dict[str, Any]:
    rt = require_rt()
    await asyncio.to_thread(sync_all_google_categories_to_tree, rt.db)
    rep = await asyncio.to_thread(rt.db.reprioritize_pending_jobs_by_tier)
    clean_res = await asyncio.to_thread(rt.db.reclean_and_verify_all_leads) if rescore_leads else {"ok": True, "skipped": True}
    rt.emit_stream_event(
        {"type": "log", "text": f"[TIER ORDER SYNC] Events Tier-1 ({rep['tier_1']}), Hospitals Tier-2 ({rep['tier_2']}), Removed {rep['removed_foreign_pending']} foreign noise pending jobs."}
    )
    return {"ok": True, "reprioritized": rep, "rescore": clean_res}


@app.post("/api/leads/enrich-emails")
async def enrich_emails_route(max_sites: int = Query(default=40), workers: int = Query(default=4)) -> Dict[str, Any]:
    rt = require_rt()
    res = await asyncio.to_thread(run_work_safe_email_enrichment, rt.db, max_sites, workers)
    rt.emit_stream_event(
        {"type": "log", "text": f"[EMAIL ENRICHER] Scanned {res['scanned']} websites -> unlocked {res['emails_unlocked']} emails & {res['socials_unlocked']} social links!"}
    )
    return res


@app.post("/api/cluster/clear-ram")
async def cluster_clear_ram() -> Dict[str, Any]:
    rt = require_rt()
    keep = get_selected_brain_model(rt.db, rt.hw)
    ollama_res = await enforce_single_ollama_model(keep)
    rt.perf_mode = "work_safe"
    rt.override_slots = 1
    rt.hw = rt.sample_hw()
    rt.db.wal_checkpoint("TRUNCATE")
    gc.collect()
    rt.emit_stream_event({"type": "log", "text": f"[RAM PURGE] Unloaded {ollama_res['unloaded']} extra models; kept ONLY '{keep}' + Work-Safe 10GB reserve!"})
    return {"ok": True, "kept_model": keep, "unloaded_models": ollama_res["unloaded"], "hardware": rt.hw}


@app.post("/api/cluster/reset-fresh")
async def cluster_reset_fresh(propagate: bool = Query(default=True)) -> Dict[str, Any]:
    rt = require_rt()
    rt.worker_stop_event.set()
    async with rt.coordinator_lock:
        for t in list(rt.active_tasks.values()):
            t.cancel()
        if rt.active_tasks:
            try:
                await asyncio.wait_for(
                    asyncio.gather(*list(rt.active_tasks.values()), return_exceptions=True),
                    timeout=4.0,
                )
            except asyncio.TimeoutError:
                pass
        rt.active_tasks.clear()
        rt.active_jobs.clear()
        rt.active_checkpoints.clear()

        if propagate:
            peers = rt.election.get_online_peer_urls()
            if peers:
                async with httpx.AsyncClient(timeout=3.0) as client:
                    await asyncio.gather(
                        *[client.post(f"{u}/api/cluster/reset-fresh?propagate=false") for u in peers],
                        return_exceptions=True,
                    )

        wiped = await asyncio.to_thread(rt.db.reset_fresh_workspace)
        keep = get_selected_brain_model(rt.db, rt.hw)
        try:
            ollama_res = (await asyncio.wait_for(enforce_single_ollama_model(keep), timeout=6.0)) if propagate else {"unloaded": []}
        except asyncio.TimeoutError:
            ollama_res = {"unloaded": []}
        rt.perf_mode = "work_safe"
        rt.override_slots = 1
        rt.hw = rt.sample_hw()
        gc.collect()
        rt.worker_stop_event.clear()
        rt.emit_stream_event({"type": "log", "text": f"[FRESH RESET] Cleared {wiped['deleted_jobs']} jobs & {wiped['deleted_leads']} old leads; Work-Safe + 1-Model ({keep}) active!"})
        floor_ts = float(rt.db.get_meta("sync_floor_ts", "0") or 0.0)
        return {"ok": True, **wiped, "sync_floor_ts": floor_ts, "kept_model": keep, "unloaded_models": ollama_res["unloaded"], "hardware": rt.hw}


@app.post("/api/cluster/pc-lock")
async def cluster_pc_lock(body: PcLockBody) -> Dict[str, Any]:
    rt = require_rt()
    rt.db.set_meta("pc_lock_enabled", "1" if body.enabled else "0")
    if body.allowed_macs is not None:
        rt.db.set_meta("allowed_pc_macs", ",".join(m.strip().upper() for m in body.allowed_macs if m.strip()))
    return {"ok": True, "pc_lock_enabled": body.enabled, "peers": [p.get("mac_addr") for p in rt.db.list_peers()]}


@app.get("/api/leads/recent")
async def recent_leads_route(
    limit: int = Query(default=60, le=250),
    country: str = Query(default=""),
    category: str = Query(default=""),
    min_quality: float = Query(default=0.0),
    q: str = Query(default=""),
    has_phone: bool = Query(default=False),
    has_email: bool = Query(default=False),
) -> Dict[str, Any]:
    rt = require_rt()
    leads = await asyncio.to_thread(
        rt.db.get_recent_structured_leads,
        limit=limit,
        country=country,
        category=category,
        min_quality=min_quality,
        q=q,
        has_phone=has_phone,
        has_email=has_email,
    )
    return {"ok": True, "leads": leads}


async def _run_jarvis_action(rt: ClusterRuntime, intent: Dict[str, Any]) -> Dict[str, Any]:
    act = intent.get("action")
    if act == "train_curriculum":
        return await rt.knowledge.run_full_pretraining(
            llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b",
            log_cb=lambda m: rt.emit_stream_event({"type": "log", "text": m}),
        )
    if act == "seed_mandals":
        res = await asyncio.to_thread(seed_indian_mandal_jobs, rt.db, "", 120)
        deltas = rt.db.get_deltas_since(now_epoch() - 10.0, limit=500)
        asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
        return res
    if act == "tune_mode":
        return await tune_cluster(TuneBody(perf_mode=intent.get("perf_mode", "balanced"), propagate=True))
    if act == "discover_taxonomies":
        res = await discover_and_seed_new_taxonomies(
            rt.db, country=intent.get("country", "IN"), llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b"
        )
        deltas = rt.db.get_deltas_since(now_epoch() - 10.0, limit=500)
        asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
        return res
    if act == "archive_vault":
        return await asyncio.to_thread(rt.storage.archive_incremental_to_vault, 5000)
    if act == "retry_failed":
        return await retry_failed()
    if act == "seed_india":
        return await trigger_seed(SeedRequestBody(countries=["IN", "US", "GB", "AU", "AE"], max_zones_per_country=40))
    if act == "push_ota_update":
        return await trigger_ota_update_all()
    if act == "run_epoch_training":
        return await run_live_multi_epoch_training(
            rt.db,
            Path(TRAIN_DIR),
            epochs=5,
            on_epoch_cb=lambda t: rt.emit_stream_event({"type": "training_tick", **t}),
            hw=rt.hw,
        )
    if act == "prioritize_software":
        return await planner_prioritize_route(PrioritizeWaveBody(umbrella="Software & Technology", country="IN", max_cities=12))
    if act == "start_state_sweep":
        return await campaign_start_state_route(StartStateSweepBody(country="IN", state_name=intent.get("state", "Andhra Pradesh")))
    if act == "transfer_knowledge":
        return await ai_transfer_knowledge_route(TransferKnowledgeBody())
    if act == "train_code":
        return await ai_train_code_route()
    return {"ok": False}


@app.post("/api/ai/train-code")
async def ai_train_code_route() -> Dict[str, Any]:
    rt = require_rt()
    res = await run_full_code_and_repo_training(
        rt.db,
        rt.vector_trainer,
        Path(TRAIN_DIR),
        rt.hw,
        log_cb=lambda m: rt.emit_stream_event({"type": "log", "text": m}),
    )
    rt.narrate_proactively(
        f"Codebase mastery complete! I studied {res.get('modules_learned', 0)} engine modules and distilled {res.get('categories_total', 0)} categories into {res.get('target_model')}.",
        force=True,
    )
    return res


@app.get("/api/campaign/states")
async def campaign_states_route(country: str = Query(default="IN")) -> Dict[str, Any]:
    rt = require_rt()
    if not rt.db.get_state_campaigns(country):
        init_india_state_campaigns(rt.db)
    return {"ok": True, "country": country.upper(), "states": rt.db.get_state_campaigns(country)}


@app.post("/api/campaign/state-lock-mode")
async def campaign_state_lock_mode_route(body: StateLockModeBody) -> Dict[str, Any]:
    rt = require_rt()
    mode = body.mode if body.mode in ("single_state", "one_state_per_pc", "free") else "single_state"
    rt.db.set_meta("state_lock_mode", mode)
    rt.emit_stream_event({"type": "log", "text": f"[STATE LOCK] Mode set to '{mode}'"})
    return {"ok": True, "state_lock_mode": mode}


CANONICAL_12_ENGINES = [
    ("gmap_direct", "Direct Maps RPC extraction with local TLS :5003 impersonation"),
    ("gosom", "High-throughput Go Google Maps coordinate scanner"),
    ("justdial_sulekha_osm", "India JustDial + Sulekha + OpenStreetMap commercial POIs"),
    ("indiamart", "India B2B wholesalers, manufacturers & industrial suppliers"),
    ("practo_registry", "Verified Indian doctors, clinics & hospitals registry"),
    ("micro_grid_zoom", "4-Quadrant NW/NE/SW/SE zoom eliminating map 45-hit caps"),
    ("serp_social", "Bing/Yahoo/DDG + Instagram/Facebook/LinkedIn public business phones"),
    ("contact_enrich", "Concurrent official website crawl for verified emails & MX"),
    ("yellowpages_osm", "US/CA YellowPages + OSM commercial directories"),
    ("nppes_registry", "US Federal NPI medical practitioner & clinic registry"),
    ("intl_dirs_osm", "UK/AU/UAE/DE/FR/SG trade directories & OSM POIs"),
    ("intl_registry", "International licensed practitioner & medical registries"),
]


@app.get("/api/orchestration/overview")
async def orchestration_overview_route() -> Dict[str, Any]:
    rt = require_rt()

    def _collect_overview_sync() -> Dict[str, Any]:
        summary = rt.db.get_summary()
        tree = rt.db.get_structured_taxonomy_tree()
        running = rt.db.get_running_jobs()
        matrix_rows = rt.db.get_engine_matrix()
        nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
        lock_mode = rt.db.get_meta("state_lock_mode", "single_state")
        node_state_map = assign_states_per_node(
            rt.db,
            [int(n["node_id"]) for n in nodes] or [NODE_ID],
            mode=lock_mode,
        )
        story = rt.db.get_natural_zone_story(ttl_sec=15.0)
        return {
            "summary": summary,
            "tree": tree,
            "running": running,
            "matrix_rows": matrix_rows,
            "nodes": nodes,
            "lock_mode": lock_mode,
            "node_state_map": node_state_map,
            "story": story,
        }

    snap = await asyncio.to_thread(_collect_overview_sync)
    summary = snap["summary"]
    jobs = summary.get("jobs") or {}
    clean = summary.get("clean_data") or summary.get("clean_leads") or {}
    tree = snap["tree"]
    running = snap["running"]
    matrix_rows = snap["matrix_rows"]
    nodes = snap["nodes"]
    lock_mode = snap["lock_mode"]
    node_state_map = snap["node_state_map"]
    story = snap["story"]

    by_engine: Dict[str, Dict[str, Any]] = {}
    for row in matrix_rows:
        eng = str(row.get("engine") or "")
        cur = by_engine.setdefault(
            eng,
            {"engine": eng, "status": row.get("status", "ok"), "leads_total": 0, "runs": 0, "failures": 0, "cooldown_left_sec": 0.0, "avg_ms": 0.0},
        )
        cur["leads_total"] += int(row.get("leads_total") or 0)
        cur["runs"] += int(row.get("runs") or 0)
        cur["failures"] += int(row.get("failures") or 0)
        cur["cooldown_left_sec"] = max(cur["cooldown_left_sec"], float(row.get("cooldown_left_sec") or 0.0))
        if float(row.get("avg_ms") or 0.0) > 0:
            cur["avg_ms"] = float(row.get("avg_ms") or 0.0)

    engines_full = []
    for eng_name, role in CANONICAL_12_ENGINES:
        st = by_engine.get(eng_name, {"engine": eng_name, "status": "standby", "leads_total": 0, "runs": 0, "failures": 0, "cooldown_left_sec": 0.0, "avg_ms": 0.0})
        engines_full.append({**st, "enhancement_role": role})

    pc_roster = [
        {
            "node_id": n.get("node_id"),
            "status": n.get("status"),
            "device_class": (n.get("hardware") or {}).get("device_class"),
            "gpu_name": (n.get("hardware") or {}).get("gpu_name") or "CPU",
            "ram_total_gb": (n.get("hardware") or {}).get("ram_total_gb"),
            "worker_slots": n.get("worker_slots") or (n.get("hardware") or {}).get("worker_slots", 1),
            "assigned_state": node_state_map.get(int(n["node_id"]), "Andhra Pradesh"),
            "current_job": n.get("current_job") or "Standing by",
            "capabilities": (n.get("hardware") or {}).get("capabilities") or [],
        }
        for n in nodes
    ]

    stages = [
        {"stage": 1, "name": "Category & Buyer Synonym Expansion", "status": "active", "metric": f"{tree.get('umbrellas_count', 0)} Umbrellas / {tree.get('sub_categories_count', 0)} Categories"},
        {"stage": 2, "name": f"State-Locked Zone Queue ({lock_mode})", "status": "active", "metric": f"{jobs.get('pending', 0)} queued · {len(running)} running"},
        {"stage": 3, "name": "12-Engine Parallel Execution", "status": "active" if running else "ready", "metric": f"{sum(1 for e in engines_full if e['leads_total'] > 0)}/12 engines harvesting"},
        {"stage": 4, "name": "4-Quadrant Micro-Grid Zoom Enhancement", "status": "active", "metric": f"{by_engine.get('micro_grid_zoom', {}).get('leads_total', 0)} micro-grid leads"},
        {"stage": 5, "name": "Website Contact, Email & Phone Enrich", "status": "active", "metric": f"{clean.get('with_phone', 0):,} phones · {clean.get('with_email', 0):,} emails"},
        {"stage": 6, "name": "Golden Merger Dedup + WAL + HDD Vault", "status": "active", "metric": f"{summary.get('total_leads', 0):,} clean unique leads"},
    ]
    return {
        "ok": True,
        "state_lock_mode": lock_mode,
        "stages": stages,
        "tiers": story.get("tiers", []),
        "pc_roster": pc_roster,
        "engines": engines_full,
    }


@app.get("/api/cluster/zones-story")
async def cluster_zones_story_route() -> Dict[str, Any]:
    rt = require_rt()
    return await asyncio.to_thread(rt.db.get_natural_zone_story, ttl_sec=15.0)


@app.post("/api/campaign/start-state")
async def campaign_start_state_route(body: StartStateSweepBody) -> Dict[str, Any]:
    rt = require_rt()
    res = await asyncio.to_thread(
        start_state_sweep,
        rt.db,
        body.country,
        body.state_name,
        body.include_all_google_categories,
        body.max_zones,
        body.max_categories,
    )
    deltas = rt.db.get_deltas_since(now_epoch() - 25.0, limit=1000)
    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
    rt.emit_stream_event(
        {"type": "log", "text": f"[STATE CAMPAIGN] Locked onto {body.state_name} ({res['zones_targeted']} zones x {res['categories_per_zone']} Universal/Google cats -> {res['inserted_jobs']} jobs)"}
    )
    rt.narrate_proactively(
        f"State campaign active for {body.state_name}. Queued {res['inserted_jobs']} all-business and Google category jobs across {res['zones_targeted']} cities and mandals.",
        force=True,
    )
    return res


@app.get("/api/ai/models")
async def ai_models_route() -> Dict[str, Any]:
    rt = require_rt()
    installed = await list_local_ollama_models()
    return {
        "ok": True,
        "selected": get_selected_brain_model(rt.db, rt.hw),
        "models": installed,
    }


@app.post("/api/ai/select-model")
async def ai_select_model_route(body: SelectModelBody) -> Dict[str, Any]:
    rt = require_rt()
    sel = set_selected_brain_model(rt.db, body.model_name)
    purged = await enforce_single_ollama_model(sel)
    rt.emit_stream_event({"type": "log", "text": f"[1-MODEL SWITCH] Loaded '{sel}', unloaded {purged['unloaded']}"})
    rt.narrate_proactively(f"Switched active neural brain to {sel} and cleared other models from RAM.", force=True)
    return {"ok": True, "selected": sel, "unloaded": purged["unloaded"]}


@app.post("/api/ai/transfer-knowledge")
async def ai_transfer_knowledge_route(body: Optional[TransferKnowledgeBody] = None) -> Dict[str, Any]:
    rt = require_rt()
    b = body or TransferKnowledgeBody()
    res = await transfer_knowledge_to_model(
        rt.db,
        rt.vector_trainer,
        Path(TRAIN_DIR),
        rt.hw,
        base_model=b.base_model,
        target_alias=b.target_alias,
    )
    rt.emit_stream_event(
        {"type": "log", "text": f"[KNOWLEDGE TRANSFER] Distilled {res['categories_transferred']} Google categories & vectors onto {res['base_model']} -> {res['target_model']}"}
    )
    rt.narrate_proactively(
        f"Knowledge distillation finished. Transferred {res['categories_transferred']} Google categories and {res['vectors_indexed']} vectors into {res['target_model']}.",
        force=True,
    )
    return res


@app.get("/api/ai/dataset-audit")
async def ai_dataset_audit_route(min_quality: float = Query(default=45.0)) -> Dict[str, Any]:
    rt = require_rt()
    audit = await asyncio.to_thread(audit_training_dataset, rt.db, rt.storage.cold_dir, Path(TRAIN_DIR), min_quality)
    env = await asyncio.to_thread(check_ml_environment, rt.storage.cold_dir)
    return {"ok": True, "audit": audit, "ml_env": env}


@app.post("/api/ai/build-gold-dataset")
async def ai_build_gold_dataset_route(body: Optional[BuildGoldBody] = None) -> Dict[str, Any]:
    rt = require_rt()
    b = body or BuildGoldBody()
    res = await asyncio.to_thread(
        build_gold_training_corpus,
        rt.db,
        rt.storage.cold_dir,
        Path(TRAIN_DIR),
        b.min_quality,
        b.max_per_category,
    )
    rt.db.record_online_learning(
        topic="Gold Corpus Built (85/10/5)",
        summary=f"Audited & balanced {res['qualified_leads_used']} clean leads into {res['total_training_examples']} multi-task examples across {res['categories_balanced']} categories.",
        source_url=str(res["gold_dir"]),
        items_added=int(res["total_training_examples"]),
    )
    rt.emit_stream_event({"type": "log", "text": f"[GOLD DATASET] Built {res['total_training_examples']} clean rows -> {res['gold_dir']}"})
    return res


@app.get("/api/ai/cluster-training-status")
async def ai_cluster_training_status() -> Dict[str, Any]:
    rt = require_rt()
    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
    topo = get_cluster_training_topology(nodes, rt.hw)
    audit = await asyncio.to_thread(audit_training_dataset, rt.db, rt.storage.cold_dir, Path(TRAIN_DIR), 45.0)
    return {"ok": True, "topology": topo, "audit_summary": audit}


@app.get("/api/ai/models-visual")
async def ai_models_visual() -> Dict[str, Any]:
    """Unified visual-first telemetry for ScraperAI models, GGUF quantizations, 5-stage curriculum, and multi-PC topology."""
    rt = require_rt()
    from model_manager import get_loaded_ollama_models
    from voice_engine import MODELS_VOICE_DIR, WHISPER_MODEL_SIZE, _kokoro_native_ready

    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
    topo = get_cluster_training_topology(nodes, rt.hw)
    selected = get_selected_brain_model(rt.db, rt.hw)
    audit, env_info, installed, loaded_ps = await asyncio.gather(
        asyncio.to_thread(audit_training_dataset, rt.db, rt.storage.cold_dir, Path(TRAIN_DIR), 45.0),
        asyncio.to_thread(check_ml_environment, rt.storage.cold_dir),
        list_local_ollama_models(),
        get_loaded_ollama_models(),
    )
    hot_names = {str(m.get("name") or m.get("model") or "").lower() for m in loaded_ps}

    inventory: List[Dict[str, Any]] = []
    for m in installed:
        nm = str(m.get("name") or "")
        is_hot = nm.lower() in hot_names
        is_custom = any(k in nm.lower() for k in ("scraper", "jarvis"))
        inventory.append({
            "name": nm,
            "role": "Custom Distilled Scraper Brain" if is_custom else "Primary LLM Reasoning Core",
            "quant": m.get("quantization_level") or "Q4_K_M",
            "params": m.get("parameter_size") or ("7B" if "7b" in nm.lower() else "3B" if "3b" in nm.lower() else "1.5B"),
            "size_gb": float(m.get("size_gb") or 0.0),
            "status": "ACTIVE IN VRAM" if is_hot else ("SELECTED" if nm == selected else "STANDBY"),
            "hot": is_hot,
            "selected": nm == selected,
            "kind": "ollama",
        })

    models_dir = rt.storage.cold_dir / "models"
    gold_dir = rt.storage.cold_dir / "custom_model_training"
    gguf_files = list(models_dir.glob("*.gguf")) if models_dir.exists() else []
    modelfiles = list(models_dir.glob("Modelfile.*")) if models_dir.exists() else []
    has_adapter = bool(list(models_dir.glob("run_*/lora_adapter"))) if models_dir.exists() else False
    has_merged = bool(list(models_dir.glob("run_*/merged_fp16"))) if models_dir.exists() else False
    has_gold = (gold_dir / "train.jsonl").exists()

    for gf in gguf_files:
        sz = round(gf.stat().st_size / (1024 ** 3), 2)
        qtag = "Q5_K_M" if "Q5_K_M" in gf.name else ("Q4_K_M" if "Q4_K_M" in gf.name else "GGUF")
        inventory.append({
            "name": gf.name,
            "role": "Compiled Abliterated ScraperAI Artifact",
            "quant": qtag,
            "params": "3B/7B",
            "size_gb": sz,
            "status": "COMPILED GGUF",
            "hot": False,
            "selected": False,
            "kind": "gguf",
        })

    # Always include built-in local voice & vector sub-models so every AI Subsystem is visible
    inventory.append({
        "name": "kokoro-82m-v1.0",
        "role": "British Male Speech Engine (CPU ONNX)",
        "quant": "ONNX-FP32",
        "params": "82M",
        "size_gb": 0.33 if _kokoro_native_ready() else 0.0,
        "status": "READY (0 VRAM)" if _kokoro_native_ready() else "MISSING",
        "hot": _kokoro_native_ready(),
        "selected": False,
        "kind": "voice_tts",
    })
    inventory.append({
        "name": f"faster-whisper-{WHISPER_MODEL_SIZE}",
        "role": "Indian-English & Dev Vocab STT",
        "quant": "CT2-INT8",
        "params": "244M" if WHISPER_MODEL_SIZE == "small" else WHISPER_MODEL_SIZE,
        "size_gb": 0.25,
        "status": "READY (CPU INT8)",
        "hot": False,
        "selected": False,
        "kind": "voice_stt",
    })
    inventory.append({
        "name": "cluster-vector-classifier",
        "role": "Lead Category & Zone Genuineness Scorer",
        "quant": "SQLite-Vec",
        "params": "Local",
        "size_gb": 0.05,
        "status": "TRAINING LIVE" if rt.db.get_training_metrics(limit=1) else "READY",
        "hot": True,
        "selected": False,
        "kind": "vector",
    })

    quant_pipeline = [
        {"stage": 1, "label": "40/40/20 Gold Corpus", "bit": "JSONL", "status": "done" if has_gold else "pending", "pct": 100 if has_gold else min(90, int((audit.get("total_live_leads") or 0) / 10))},
        {"stage": 2, "label": "4-Bit NF4 QLoRA SFT", "bit": "NF4 r=16", "status": "done" if has_adapter else ("ready" if env_info.get("all_ml_packages_ready") else "setup"), "pct": 100 if has_adapter else (25 if has_gold else 0)},
        {"stage": 3, "label": "FP16 Weight Merge", "bit": "FP16", "status": "done" if has_merged else "pending", "pct": 100 if has_merged else 0},
        {"stage": 4, "label": "GGUF Compression", "bit": env_info.get("recommended_quantization") or "Q4_K_M", "status": "done" if gguf_files else "pending", "pct": 100 if gguf_files else 0},
        {"stage": 5, "label": "5% Blind Holdout Gate", "bit": ">=99% JSON", "status": "done" if modelfiles else "pending", "pct": 100 if modelfiles else 0},
        {"stage": 6, "label": "Ollama Promotion", "bit": "Hermes XML", "status": "done" if any("scraper" in m["name"].lower() for m in inventory) else ("ready" if modelfiles else "pending"), "pct": 100 if any("scraper" in m["name"].lower() for m in inventory) else 0},
    ]

    _gs_raw = audit.get("gold_splits") or {}
    _gs_norm = {
        "train": int(_gs_raw.get("train.jsonl", _gs_raw.get("train", 0)) or 0),
        "val": int(_gs_raw.get("val.jsonl", _gs_raw.get("val", 0)) or 0),
        "test": int(_gs_raw.get("test.jsonl", _gs_raw.get("test", 0)) or 0),
    }
    return {
        "ok": True,
        "selected_model": selected,
        "models_inventory": inventory,
        "quantization_pipeline": quant_pipeline,
        "gold_corpus": _gs_norm,
        "corpus_mix": {
            "leads_pct": 40,
            "code_curriculum_pct": 40,
            "general_replay_pct": 20,
            "splits": _gs_norm,
            "audit": audit,
        },
        "ml_env": env_info,
        "topology": topo,
        "training_stages": rt.db.get_training_stages(),
        "training_metrics": rt.db.get_training_metrics(limit=12),
    }


@app.get("/api/ai/gold-dataset/pack")
async def ai_gold_dataset_pack(split: str = Query(default="train"), offset: int = Query(default=0), limit: int = Query(default=500)) -> Dict[str, Any]:
    rt = require_rt()
    clean_split = split if split in ("train", "val", "test") else "train"
    target = rt.storage.cold_dir / "custom_model_training" / f"{clean_split}.jsonl"
    if not target.exists():
        return {"ok": False, "error": f"{clean_split}.jsonl not built yet. Run POST /api/ai/build-gold-dataset first."}
    lines = [ln for ln in target.read_text(encoding="utf-8").splitlines() if ln.strip()]
    chunk = [json.loads(x) for x in lines[max(0, offset) : max(0, offset) + min(limit, 1000)]]
    return {"ok": True, "split": clean_split, "total": len(lines), "offset": offset, "count": len(chunk), "rows": chunk}


@app.get("/api/ai/gold-dataset/download/{split}")
async def ai_gold_dataset_download(split: str) -> FileResponse:
    rt = require_rt()
    clean_split = split if split in ("train", "val", "test") else "train"
    target = rt.storage.cold_dir / "custom_model_training" / f"{clean_split}.jsonl"
    if not target.is_file():
        raise HTTPException(status_code=404, detail=f"{clean_split}.jsonl not built yet")
    return FileResponse(path=str(target), filename=f"{clean_split}.jsonl", media_type="application/x-ndjson")


@app.post("/api/ai/pull-gold-and-train")
async def ai_pull_gold_and_train(body: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    rt = require_rt()
    cfg = body or {}
    coord_url = str(cfg.get("coordinator_url") or "").strip().rstrip("/")
    gold_dir = rt.storage.cold_dir / "custom_model_training"
    gold_dir.mkdir(parents=True, exist_ok=True)
    if coord_url and coord_url != NODE_URL:
        async with httpx.AsyncClient(timeout=30.0) as client:
            for sp in ("train", "val", "test"):
                r = await client.get(f"{coord_url}/api/ai/gold-dataset/download/{sp}")
                if r.status_code == 200 and r.content:
                    (gold_dir / f"{sp}.jsonl").write_bytes(r.content)
    res = await asyncio.to_thread(
        launch_custom_model_training,
        rt.storage.cold_dir,
        str(cfg.get("base_model") or "huihui_ai/Qwen2.5-3B-Instruct-abliterated"),
        str(cfg.get("quant_type") or "Q4_K_M"),
        int(cfg.get("epochs") or 2),
        int(cfg.get("max_steps") or 0),
        bool(cfg.get("dry_run", False)),
    )
    rt.emit_stream_event({"type": "log", "text": f"[REMOTE QLORA] Node #{NODE_ID} triggered Gold training ({res.get('ok')})"})
    return res


@app.post("/api/ai/train-remote")
async def ai_train_remote(body: Optional[TrainOwnModelBody] = None) -> Dict[str, Any]:
    rt = require_rt()
    b = body or TrainOwnModelBody()
    gold_dir = rt.storage.cold_dir / "custom_model_training"
    if not (gold_dir / "train.jsonl").exists():
        await asyncio.to_thread(build_gold_training_corpus, rt.db, rt.storage.cold_dir, Path(TRAIN_DIR), 45.0, 300)
    nodes = rt.election.get_online_nodes()
    cuda_peer = next(
        (
            n
            for n in nodes
            if int(n.get("node_id") or 0) != NODE_ID
            and ((n.get("hardware") or {}).get("can_cuda_train") or ((n.get("hardware") or {}).get("gpu_vendor") == "nvidia" and float((n.get("hardware") or {}).get("gpu_vram_total_gb") or 0) >= 5.5))
        ),
        None,
    )
    if cuda_peer and cuda_peer.get("node_url"):
        t_url = str(cuda_peer["node_url"]).rstrip("/")
        async with httpx.AsyncClient(timeout=180.0) as client:
            r = await client.post(
                f"{t_url}/api/ai/pull-gold-and-train",
                json={
                    "coordinator_url": NODE_URL,
                    "base_model": b.base_model,
                    "quant_type": b.quant_type,
                    "epochs": b.epochs,
                    "max_steps": b.max_steps,
                    "dry_run": b.dry_run,
                },
            )
            data = r.json() if r.status_code == 200 else {"ok": False, "error": f"Worker HTTP {r.status_code}"}
        await rt.peer_comms.broadcast_agent_note(
            [t_url],
            int(cuda_peer["node_id"]),
            "qlora_train",
            f"Commander dispatched Gold 40/40/20 training to PC #{cuda_peer['node_id']} ({cuda_peer.get('hardware', {}).get('gpu_name')}).",
            emit_cb=rt.emit_stream_event,
        )
        return {"ok": bool(data.get("ok")), "target_node_id": cuda_peer["node_id"], "target_url": t_url, **data}
    return await ai_train_own_model_route(b)


@app.post("/api/ai/train-own-model")
async def ai_train_own_model_route(body: Optional[TrainOwnModelBody] = None) -> Dict[str, Any]:
    rt = require_rt()
    b = body or TrainOwnModelBody()
    res = await asyncio.to_thread(
        launch_custom_model_training,
        rt.storage.cold_dir,
        b.base_model,
        b.quant_type,
        b.epochs,
        b.max_steps,
        b.dry_run,
    )
    if res.get("ok") and not b.dry_run:
        rt.emit_stream_event({"type": "log", "text": f"[OWN AI MODEL] Finished QLoRA/GGUF step ({b.base_model} {b.quant_type})"})
    return res


@app.get("/api/voice/status")
async def voice_status_route() -> Dict[str, Any]:
    return {"ok": True, **(await check_voice_stack_status())}


@app.post("/api/voice/tts")
async def voice_tts_route(body: VoiceTtsBody) -> Response:
    res = await synthesize_tts_audio(body.text, voice=body.voice)
    if res.get("ok") and res.get("audio_bytes"):
        return Response(
            content=res["audio_bytes"],
            media_type=res.get("media_type", "audio/mpeg"),
            headers={"X-Voice-Engine": str(res.get("engine", "kokoro"))},
        )
    return JSONResponse(res)


@app.post("/api/voice/stt")
async def voice_stt_route(request: Request) -> Dict[str, Any]:
    raw_blob = await request.body()
    fname = request.headers.get("x-audio-filename", "mic.webm")
    if request.headers.get("content-type", "").startswith("application/json"):
        try:
            payload = json.loads(raw_blob.decode("utf-8"))
            raw_blob = base64.b64decode(payload.get("audio_b64", ""))
            fname = payload.get("filename") or fname
        except Exception:
            raw_blob = b""
    return await transcribe_stt_audio(raw_blob, filename=fname)


@app.post("/api/jarvis/chat")
async def jarvis_chat(body: JarvisChatBody, x_jarvis_relay: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    rt = require_rt()
    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
    return await rt.jarvis.chat(
        body.message,
        body.session_id,
        nodes,
        rt.hw,
        action_runner=lambda intent: _run_jarvis_action(rt, intent),
        allow_relay=not bool(x_jarvis_relay),
    )


@app.post("/api/jarvis/chat-stream")
async def jarvis_chat_stream(body: JarvisChatBody, x_jarvis_relay: Optional[str] = Header(default=None)) -> StreamingResponse:
    rt = require_rt()
    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())

    async def event_stream():
        async for ev in rt.jarvis.stream_chat(
            body.message,
            body.session_id,
            nodes,
            rt.hw,
            action_runner=lambda intent: _run_jarvis_action(rt, intent),
            allow_relay=not bool(x_jarvis_relay),
        ):
            yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.get("/api/jarvis/welcome")
async def jarvis_welcome() -> Dict[str, Any]:
    rt = require_rt()
    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
    return {
        "ok": True,
        "text": rt.jarvis.build_welcome_briefing(nodes),
        "jarvis_model": rt.hw.get("jarvis_model") or rt.hw.get("llm_model") or "qwen2.5:7b",
    }


@app.get("/api/jarvis/history")
async def jarvis_history(session_id: str = Query(default="default")) -> Dict[str, Any]:
    rt = require_rt()
    return {"ok": True, "history": rt.db.get_jarvis_history(session_id=session_id, limit=30)}


@app.delete("/api/jarvis/history")
async def jarvis_history_clear(session_id: str = Query(default="default")) -> Dict[str, Any]:
    rt = require_rt()
    return {"ok": True, "cleared": rt.db.clear_jarvis_history(session_id)}


@app.post("/api/taxonomy/discover")
async def discover_taxonomies_route(body: DiscoverTaxonomyBody) -> Dict[str, Any]:
    rt = require_rt()
    res = await discover_and_seed_new_taxonomies(
        rt.db,
        country=body.country,
        llm_model=rt.hw.get("llm_model") or "qwen2.5:1.5b",
        max_zones=body.max_zones,
    )
    deltas = rt.db.get_deltas_since(now_epoch() - 15.0, limit=500)
    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), deltas["jobs"], []))
    rt.emit_stream_event({"type": "log", "text": f"[TAXONOMY DISCOVERY] Added {len(res['discovered_now'])} categories -> {res['jobs_queued']} zone jobs"})
    if res.get("discovered_now"):
        rt.narrate_proactively(
            f"Online research complete. I learned {len(res['discovered_now'])} new categories including {res['discovered_now'][0]}, and queued {res['jobs_queued']} priority zones.",
            force=True,
        )
    return res


@app.post("/api/storage/archive-now")
async def archive_now() -> Dict[str, Any]:
    rt = require_rt()
    res = await asyncio.to_thread(rt.storage.archive_incremental_to_vault, 20000)
    rt.emit_stream_event({"type": "log", "text": f"[VAULT ARCHIVE] Synced {res.get('archived_now', 0)} leads -> {res.get('cold_archive_dir')}"})
    return {"ok": True, **res}


@app.get("/api/cluster/estimates")
async def cluster_estimates(country: str = Query(default="")) -> Dict[str, Any]:
    rt = require_rt()
    est = await asyncio.to_thread(estimate_district_completeness, rt.db, country=country)
    return {"ok": True, "estimates": est}


@app.get("/api/cluster/bundle.tar.gz")
async def get_ota_bundle(x_api_key: Optional[str] = Header(default=None)) -> Response:
    verify_api_key(x_api_key)
    blob, ver, sig = build_signed_bundle(BASE_DIR, API_KEY)
    return Response(
        content=blob,
        media_type="application/gzip",
        headers={"X-Bundle-Version": ver, "X-Bundle-Signature": sig},
    )


@app.get("/api/ai/gguf")
async def list_compiled_gguf() -> Dict[str, Any]:
    rt = require_rt()
    models_dir = rt.storage.cold_dir / "models"
    items = []
    if models_dir.exists():
        for gf in sorted(models_dir.glob("*.gguf")):
            items.append({
                "filename": gf.name,
                "size_mb": round(gf.stat().st_size / (1024 ** 2), 2),
                "download_url": f"/api/ai/gguf/{gf.name}",
            })
    return {"ok": True, "models_dir": str(models_dir), "gguf_files": items}


@app.get("/api/ai/gguf/{filename}")
async def download_compiled_gguf(filename: str) -> FileResponse:
    rt = require_rt()
    safe_name = Path(filename).name
    if safe_name != filename or not safe_name.lower().endswith(".gguf"):
        raise HTTPException(status_code=400, detail="Only .gguf weight filenames allowed")
    target = rt.storage.cold_dir / "models" / safe_name
    if not target.is_file():
        raise HTTPException(status_code=404, detail=f"GGUF model '{safe_name}' not compiled yet")
    return FileResponse(path=str(target), filename=safe_name, media_type="application/octet-stream")


@app.post("/api/p2p/self-update")
async def receive_self_update(body: OtaUpdateBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    blob = base64.b64decode(body.bundle_b64.encode("ascii"))
    try:
        res = verify_and_apply_bundle(blob, body.signature, API_KEY, BASE_DIR)
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    rt.app_version = str(res.get("version") or rt.app_version)
    rt.db.wal_checkpoint("FULL")
    rt.emit_stream_event({"type": "log", "text": f"[OTA UPDATE] Applied bundle v{res['version']} ({res['updated_files']} files)"})
    if body.restart and os.getenv("DISABLE_OTA_SELF_RESTART", "0") != "1":
        _schedule_clean_restart(0.8)
    return res


@app.post("/api/cluster/update-all")
async def trigger_ota_update_all() -> Dict[str, Any]:
    rt = require_rt()
    blob, ver, sig = build_signed_bundle(BASE_DIR, API_KEY)
    b64 = base64.b64encode(blob).decode("ascii")
    peers = rt.election.get_online_peer_urls()
    should_restart = os.getenv("DISABLE_OTA_SELF_RESTART", "0") != "1"
    results = []
    if peers:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resps = await asyncio.gather(
                *[
                    client.post(
                        f"{u}/api/p2p/self-update",
                        json={"bundle_b64": b64, "signature": sig, "restart": should_restart},
                        headers={"X-API-Key": API_KEY},
                    )
                    for u in peers
                ],
                return_exceptions=True,
            )
            for u, r in zip(peers, resps):
                results.append({"peer": u, "ok": isinstance(r, httpx.Response) and r.status_code == 200})
    rt.emit_stream_event({"type": "log", "text": f"[OTA FLEET] Pushed bundle v{ver} to {len(peers)} peer(s)."})
    return {"ok": True, "version": ver, "signature": sig, "peers_updated": results}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("node:app", host=HOST, port=PORT, log_level="info")
