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
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import gc
import hashlib
import json
import os
import secrets
import shutil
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
from adaptive_dispatch import build_quadrant_boxes, classify_hub_density, is_zone_saturated
from dataset_builder import audit_training_dataset, build_gold_training_corpus
from engine_audit import get_aligned_engines_for_country, run_live_india_engine_audit
from export_gold_dataset import export_gold_dataset
from folder_vault import build_vault_tree, export_vault_folder_filtered, route_lead_to_vault_folders
from redis_bus import HybridStreamBus
from storage_manager import MultiDriveVaultManager
from swarm_bus import (
    SwarmBusState,
    classify_batch_with_3b,
    count_hard_example_deltas,
    detect_outbound_exit_ip,
    escalate_low_confidence_to_7b,
    run_strategist_cycle,
)
from discovery import WifiAutoDiscovery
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


def _load_or_create_cluster_token() -> str:
    env_tok = os.getenv("CLUSTER_TOKEN", "").strip()
    if env_tok:
        return env_tok
    tok_path = BASE_DIR / "data" / ".cluster_token"
    tok_path.parent.mkdir(parents=True, exist_ok=True)
    if tok_path.exists():
        val = tok_path.read_text(encoding="utf-8").strip()
        if val:
            return val
    val = secrets.token_hex(24)
    try:
        tok_path.write_text(val, encoding="utf-8")
    except Exception:
        pass
    return val


CLUSTER_TOKEN = _load_or_create_cluster_token()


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
    cluster_epoch: int = 0
    sender_now: float = 0.0
    exit_ip_hash: str = ""
    queue_remaining: int = 0
    app_version: str = ""
    hardware: Dict[str, Any] = {}


class SwarmSignalBody(BaseModel):
    exit_ip_hash: str = ""
    engine: str = ""
    signal_type: str = "cooldown_signal"
    duration_sec: float = 90.0
    source_node: int = 1
    reason: str = "http_429"


class AiEscalateBody(BaseModel):
    items: List[Dict[str, Any]] = []


class ClassifyBatchBody(BaseModel):
    leads: List[Dict[str, Any]] = []


class EdgeSubmitBody(BaseModel):
    worker_id: str = "edge_browser"
    job_id: str = ""
    leads: List[Dict[str, Any]] = []
    mark_completed: bool = False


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
    sender_now: float = 0.0
    cluster_epoch: int = 0
    local_seq: int = 0
    batch_id: str = ""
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
    epochs: int = 2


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
            cluster_token=CLUSTER_TOKEN,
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
        self.ops_feed: deque[Dict[str, Any]] = deque(maxlen=120)
        now_init = time.time()
        self.background_loops: Dict[str, Dict[str, Any]] = {
            "coordinator_loop": {"status": "booting", "current_task": "Initializing", "last_tick_ts": now_init, "next_run_in_sec": 0.0, "error_count": 0},
            "worker_pool_loop": {"status": "booting", "current_task": "Initializing", "last_tick_ts": now_init, "next_run_in_sec": 0.0, "error_count": 0},
            "email_enricher": {"status": "idle", "current_task": "Waiting for enrich queue", "last_tick_ts": now_init, "next_run_in_sec": 6.0, "error_count": 0},
            "vector_indexer": {"status": "idle", "current_task": "Awaiting leads", "last_tick_ts": now_init, "next_run_in_sec": 2.0, "error_count": 0},
            "vault_archiver": {"status": "idle", "current_task": "Standby", "last_tick_ts": now_init, "next_run_in_sec": 180.0, "error_count": 0},
            "sync_push": {"status": "idle", "current_task": "Standby", "last_tick_ts": now_init, "next_run_in_sec": 0.0, "error_count": 0},
            "qlora_trainer": {"status": "idle", "current_task": "Ready (Max 2 Epochs)", "last_tick_ts": now_init, "next_run_in_sec": 0.0, "error_count": 0},
            "swarm_strategist": {"status": "idle", "current_task": "Monitoring Exit-IP & yields", "last_tick_ts": now_init, "next_run_in_sec": 120.0, "error_count": 0},
        }
        self.swarm = SwarmBusState()
        self.redis_bus = HybridStreamBus()
        self.vault_mgr = MultiDriveVaultManager(
            BASE_DIR / "data",
            primary_override=os.getenv("ARCHIVE_HDD_DIR", ""),
        )
        self.exit_ip_hash: str = detect_outbound_exit_ip()
        self.assigned_queue_count: int = 0
        self._op_locks: Dict[str, asyncio.Lock] = {
            "qlora_train": asyncio.Lock(),
            "epoch_train": asyncio.Lock(),
            "compile_brain": asyncio.Lock(),
            "ota_push": asyncio.Lock(),
            "state_sweep": asyncio.Lock(),
            "code_train": asyncio.Lock(),
        }
        self._xray_runtime_cache_ts: float = 0.0
        self._xray_runtime_cache: Optional[Dict[str, Any]] = None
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

    def update_loop(self, name: str, status: str, current_task: str, next_run_in_sec: float = 0.0, inc_error: bool = False) -> None:
        prev_err = int((self.background_loops.get(name) or {}).get("error_count") or 0)
        self.background_loops[name] = {
            "status": str(status or "running"),
            "current_task": str(current_task or "")[:140],
            "last_tick_ts": time.time(),
            "next_run_in_sec": round(max(0.0, float(next_run_in_sec or 0.0)), 1),
            "error_count": prev_err + (1 if (inc_error or status == "error") else 0),
        }

    def record_ops(self, category: str, summary: str, node_id: int = 0, engine: str = "", duration_ms: float = 0.0) -> None:
        ev = {
            "ts": time.time(),
            "category": str(category or "SCRAPE").upper(),
            "node_id": int(node_id or NODE_ID),
            "engine": str(engine or ""),
            "duration_ms": round(float(duration_ms or 0.0), 1),
            "summary": str(summary or "")[:220],
            "message": str(summary or "")[:220],
        }
        self.ops_feed.append(ev)
        self.emit_stream_event({"type": "ops_event", **ev})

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
            "cluster_epoch": int(self.db.get_meta("cluster_epoch", "1") or 1),
            "sender_now": now_epoch(),
            "exit_ip_hash": self.exit_ip_hash,
            "queue_remaining": int(self.assigned_queue_count),
            "app_version": self.app_version,
            "hardware": self.hw,
        }


def is_authorized_lan_request(client_host: str, token_header: Optional[str]) -> bool:
    """Allows loopback UI requests freely while requiring X-Cluster-Token from remote LAN callers."""
    if str(client_host or "").strip() in ("127.0.0.1", "::1", "localhost"):
        return True
    if os.getenv("DISABLE_LAN_CLUSTER_TOKEN", "0") == "1":
        return True
    return bool(CLUSTER_TOKEN and str(token_header or "").strip() == CLUSTER_TOKEN)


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
        rt.hw = await asyncio.to_thread(rt.sample_hw)
        rt.exit_ip_hash = await asyncio.to_thread(detect_outbound_exit_ip)
        rt.swarm.update_node_exit_ip(NODE_ID, rt.exit_ip_hash)
        await asyncio.to_thread(
            rt.db.upsert_peer,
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
            await asyncio.to_thread(rt.db.wal_checkpoint, "FULL")

        hb = await asyncio.to_thread(rt.build_self_status)
        rt.election.update_self(hb)
        peer_urls = rt.election.get_online_peer_urls()
        if peer_urls:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resps = await asyncio.gather(
                    *[client.post(f"{u}/api/p2p/heartbeat", json=hb, headers={"X-API-Key": API_KEY, "X-Cluster-Token": CLUSTER_TOKEN}) for u in peer_urls],
                    return_exceptions=True,
                )
            for resp in resps:
                if isinstance(resp, Exception) or getattr(resp, "status_code", 500) >= 400:
                    continue
                try:
                    ack = resp.json()
                    ack_mode = str(ack.get("state_lock_mode") or "").strip()
                    if ack_mode in ("single_state", "one_state_per_pc"):
                        await asyncio.to_thread(rt.db.set_meta, "state_lock_mode", ack_mode)
                    for c_eng in ack.get("cooldown_engines_by_ip") or []:
                        rt.swarm.report_cooldown(rt.exit_ip_hash, str(c_eng), duration_sec=60.0, source_node=int(ack.get("ack_from") or 1))
                    if NODE_ID != 1:
                        for jrow in ack.get("assigned_jobs") or []:
                            if isinstance(jrow, dict) and jrow.get("id"):
                                await asyncio.to_thread(rt.db.force_accept_assignment, jrow, NODE_ID)
                except Exception:
                    pass
        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=GOSSIP_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def coordinator_loop(rt: ClusterRuntime) -> None:
    try:
        await asyncio.wait_for(rt.boot_sync_done.wait(), timeout=20.0)
    except asyncio.TimeoutError:
        pass
    while not rt.shutting_down.is_set():
        rt.update_loop("coordinator_loop", "running" if rt.election.am_i_coordinator() else "standby", "Checking peers & AP Tier-1 queue", GOSSIP_INTERVAL_SEC)
        try:
            if rt.election.am_i_coordinator():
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
                                try:
                                    resp = await client.post(
                                        f"{p_url}/api/p2p/self-update",
                                        json={"bundle_b64": b64, "signature": sig, "restart": should_restart},
                                        headers={"X-API-Key": API_KEY},
                                    )
                                    if resp.status_code == 200:
                                        rt._ota_pushed_at[p_url] = now_ota
                                        rt.emit_stream_event(
                                            {"type": "log", "text": f"[WIFI OTA AUTO-SYNC] Updated PC #{p.get('node_id')} ({p_ver} -> {ver})"}
                                        )
                                    else:
                                        rt._ota_pushed_at[p_url] = now_ota - 75.0
                                except Exception:
                                    rt._ota_pushed_at[p_url] = now_ota - 75.0

                            await asyncio.gather(*[_push_one_ota(p) for p in mismatched], return_exceptions=True)

                adv = await asyncio.to_thread(check_and_advance_state_campaign, rt.db, "IN")
                if adv.get("advanced"):
                    rt.narrate_proactively(
                        f"{adv['completed_state']} state sweep finished! Shifting all computers to {adv['next_state']} now.",
                        force=True,
                    )
                running = await asyncio.to_thread(rt.db.get_running_jobs)
                dead_ids = rt.election.get_dead_worker_node_ids(running)
                if dead_ids:
                    unlocked = await asyncio.to_thread(rt.db.unlock_stale_jobs, dead_ids)
                    if unlocked:
                        rt.emit_stream_event({"type": "log", "text": f"[FAILOVER] Reclaimed {len(unlocked)} interrupted jobs from Node(s) {dead_ids}"})
                        asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), unlocked, []))
                reaped = await asyncio.to_thread(rt.db.reap_expired_leases)
                if reaped:
                    rt.record_ops("SCRAPE", f"Lease reaper reclaimed {len(reaped)} expired worker job(s)", node_id=NODE_ID)
                    asyncio.create_task(rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), reaped, []))

                if not (await asyncio.to_thread(rt.db.is_cluster_paused)) and not rt.worker_stop_event.is_set():
                    lock_mode = await asyncio.to_thread(rt.db.get_meta, "state_lock_mode", "single_state")
                    active_camps = [c for c in (await asyncio.to_thread(rt.db.get_state_campaigns, "IN")) if c["status"] == "active"]
                    online_ids = [int(n["node_id"]) for n in rt.election.get_online_nodes()] or [NODE_ID]
                    node_state_map = await asyncio.to_thread(assign_states_per_node, rt.db, online_ids, mode=lock_mode)
                    if active_camps and (time.time() - getattr(rt, "_last_state_batch_ts", 0.0)) >= 4.0:
                        rt._last_state_batch_ts = time.time()
                        for st_target in set(node_state_map.values()):
                            if st_target and not rt.worker_stop_event.is_set():
                                await asyncio.to_thread(ensure_state_next_batch, rt.db, st_target, "IN", 2)

                    min_coord_ram = float(os.getenv("MIN_COORDINATOR_FREE_RAM_GB", "10.0"))
                    dispatched: List[tuple[int, str, Dict[str, Any]]] = []
                    async with rt.coordinator_lock:
                        paused_now = await asyncio.to_thread(rt.db.is_cluster_paused)
                        if not paused_now and not rt.worker_stop_event.is_set():
                            running_after = await asyncio.to_thread(rt.db.get_running_jobs)
                            open_slots = rt.election.get_idle_healthy_nodes(running_after)
                            for node_info in open_slots:
                                target_nid = int(node_info["node_id"])
                                nhw = node_info.get("hardware") or {}
                                if float(nhw.get("gpu_temp_c") or 0.0) > 72.0:
                                    continue
                                if target_nid == 1 and os.getenv("SCRAPER_BRIDGE_MODE", "real") != "mock" and float(nhw.get("ram_avail_gb") or 99.0) < min_coord_ram:
                                    continue
                                st_filter = node_state_map.get(target_nid, "") if lock_mode != "free" else ""
                                slots_n = max(1, int(nhw.get("worker_slots") or 1))
                                batch_want = max(5, min(10, slots_n * 3))
                                picks, stolen = await asyncio.to_thread(
                                    rt.db.lease_jobs_batch,
                                    target_nid,
                                    batch_want,
                                    st_filter,
                                    240.0,
                                )
                                if stolen > 0:
                                    rt.swarm.inc_counter("work_steals_count", stolen)
                                    rt.record_ops("SWARM", f"PC #{target_nid} dynamically stole {stolen} straggler job(s) across states", node_id=target_nid)
                                target_url = str(node_info.get("node_url") or "").rstrip("/")
                                for assigned in picks:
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
                        asyncio.create_task(rt.sync.push_delta_to_peers(
                            rt.election.get_online_peer_urls(),
                            [row for _, _, row in dispatched],
                            [],
                        ))
        except Exception as exc:
            rt.update_loop("coordinator_loop", "error", f"Coordinator err: {str(exc)[:60]}", GOSSIP_INTERVAL_SEC)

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

    raw_accumulated = 0

    async def save_checkpoint_fn(
        leads_batch: List[Dict[str, Any]],
        next_ckpt: Dict[str, Any],
        mark_status: Optional[str] = None,
    ) -> None:
        nonlocal raw_accumulated
        raw_accumulated += len(leads_batch or [])
        t_batch0 = time.time()
        rt.active_checkpoints[jid] = next_ckpt
        added, updated_job, inserted_rows = await asyncio.to_thread(
            rt.db.flush_batch_and_checkpoint,
            jid, NODE_ID, leads_batch, next_ckpt, mark_status,
        )
        fs = getattr(rt.db, "last_flush_stats", {}) or {}
        if fs.get("raw", 0) > 0:
            oob_txt = f", {fs['oob']} OOB->{fs['oob_zones'][0]}" if fs.get("oob") and fs.get("oob_zones") else ""
            cat_ops = "DEDUP_OOB" if (fs.get("merged", 0) > 0 or fs.get("oob", 0) > 0) else "SCRAPE"
            rt.record_ops(
                cat_ops,
                f"{job['zone']} · {job['category']} -> +{fs['raw']} raw, {fs['new']} new, {fs.get('merged', 0)} golden-merged{oob_txt} ({time.time() - t_batch0:.1f}s)",
                node_id=NODE_ID,
            )
        if mark_status == "completed":
            qdepth = int(job.get("quadrant_depth") or 0)
            hub_tier = classify_hub_density(job.get("zone", ""), district=job.get("district", ""))
            if hub_tier == "HUB_METRO" and is_zone_saturated(max(raw_accumulated, int((updated_job or job).get("leads_found") or 0)), engine_cap=60, quadrant_depth=qdepth, max_depth=2):
                kids = build_quadrant_boxes(job.get("lat") or 0.0, job.get("lng") or 0.0, job.get("radius_km") or 5.0, quadrant_depth=qdepth, max_depth=2)
                if kids:
                    enq = await asyncio.to_thread(rt.db.enqueue_quadrant_children, job, kids)
                    if enq > 0:
                        rt.swarm.inc_counter("quadrants_split_count", enq)
                        rt.record_ops("SWARM", f"Saturated HUB_METRO {job['zone']} -> split into {enq} micro-quadrants (depth={qdepth + 1})", node_id=NODE_ID)
        now_t = time.time()
        if added > 0:
            rt.leads_timestamps.extend([now_t] * added)

            def _route_batch_sync() -> None:
                vroot = rt.vault_mgr.get_active_vault_root()
                for row_d in inserted_rows:
                    try:
                        route_lead_to_vault_folders(vroot, row_d, NODE_ID)
                    except OSError:
                        vroot = rt.vault_mgr.handle_write_error_and_spool(vroot, row_d)
                        try:
                            route_lead_to_vault_folders(vroot, row_d, NODE_ID)
                        except Exception:
                            pass

            await asyncio.to_thread(_route_batch_sync)
            for ins in inserted_rows:
                await rt.redis_bus.publish_live_lead({**ins, "node_id": NODE_ID})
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
            rt.update_loop("sync_push", "running", f"Pushing +{len(inserted_rows)} leads to {len(peers)} peer(s)", 0.0)
            asyncio.create_task(rt.sync.push_delta_to_peers(peers, [updated_job] if updated_job else [], inserted_rows))
        if inserted_rows:
            asyncio.create_task(rt.sync.forward_leads_to_cloud_uplink(inserted_rows, job))

    async def engine_status_fn(ev: Dict[str, Any]) -> None:
        eng = str(ev.get("engine") or "")
        cc = str(ev.get("country") or job["country"])
        st = str(ev.get("status") or "ok")
        cd = 120.0 if st == "rate_limited" else 0.0
        if st == "rate_limited":
            rt.record_ops("ERRORS", f"[{eng}] HTTP 429 cooldown active -> 90s exit-IP pivot", node_id=NODE_ID)
            rt.swarm.report_cooldown(rt.exit_ip_hash, eng, duration_sec=90.0, source_node=NODE_ID, reason="http_429")
            rt.record_ops("SWARM", f"Exit-IP {rt.exit_ip_hash[:8]} 429 on {eng} -> pivoting healthy engines", node_id=NODE_ID)
            peer_urls = rt.election.get_online_peer_urls()
            if peer_urls:
                async def _gossip_429() -> None:
                    try:
                        async with httpx.AsyncClient(timeout=2.0) as client:
                            await asyncio.gather(
                                *[
                                    client.post(
                                        f"{u}/api/cluster/swarm-signal",
                                        json={"exit_ip_hash": rt.exit_ip_hash, "engine": eng, "duration_sec": 90.0, "source_node": NODE_ID, "reason": "http_429"},
                                        headers={"X-API-Key": API_KEY, "X-Cluster-Token": CLUSTER_TOKEN},
                                    )
                                    for u in peer_urls
                                ],
                                return_exceptions=True,
                            )
                    except Exception:
                        pass
                asyncio.create_task(_gossip_429())
        elif st in ("error", "failed") and ev.get("error"):
            rt.record_ops("ERRORS", f"[{eng}] {str(ev.get('error'))[:90]}", node_id=NODE_ID)
        elif eng:
            rt.update_loop("worker_pool_loop", "running", f"{eng}: {job['zone']} / {job['category']}", 0.5)
        await asyncio.to_thread(
            rt.db.record_engine_status,
            NODE_ID,
            cc,
            eng,
            st,
            int(ev.get("leads") or 0),
            float(ev.get("ms") or 0.0),
            str(ev.get("error") or ""),
            cd,
        )

    try:
        db_cd = await asyncio.to_thread(rt.db.get_active_cooldown_engines, NODE_ID, job["country"])
        ip_cd = rt.swarm.get_cooldowns_for_ip(rt.exit_ip_hash)
        disabled_engines = sorted(set([*(db_cd or []), *(ip_cd or [])]))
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

            paused_now = await asyncio.to_thread(rt.db.is_cluster_paused)
            if paused_now or rt.hw.get("should_emergency_drain"):
                rt.update_loop("worker_pool_loop", "paused", "Paused / Thermal Guard active", 1.2)
                await asyncio.sleep(1.2)
                continue

            max_slots = max(1, int(rt.hw.get("worker_slots") or 1))
            assigned = await asyncio.to_thread(rt.db.get_my_assigned_jobs, NODE_ID, max(max_slots * 3, 10))
            rt.assigned_queue_count = len(assigned)
            if len(rt.active_tasks) < max_slots:
                rt.worker_stop_event.clear()
                for job in assigned:
                    if len(rt.active_tasks) >= max_slots:
                        break
                    if job["id"] not in rt.active_tasks:
                        rt.active_tasks[job["id"]] = asyncio.create_task(_execute_single_job(rt, job))
            if rt.active_jobs:
                j0 = next(iter(rt.active_jobs.values()))
                rt.update_loop("worker_pool_loop", "running", f"{j0.get('zone')} / {j0.get('category')}", 0.8)
            else:
                rt.update_loop("worker_pool_loop", "idle", "Awaiting assigned jobs", 0.8)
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
            peers_snap = await asyncio.to_thread(rt.db.list_peers)
            nodes = rt.election.get_all_nodes_snapshot(peers_snap)
            summary = await asyncio.to_thread(rt.db.get_summary)
            peer_urls = rt.election.get_online_peer_urls()

            if rt.election.am_i_coordinator():
                if (cycles == 1 or cycles % 10 == 0):
                    strat = await asyncio.to_thread(run_strategist_cycle, rt.db, rt.swarm)
                    rt.update_loop("swarm_strategist", "running", f"Issued {strat.get('directives_issued', 0)} Swarm directives", 300.0)
                    if strat.get("directives_issued", 0) > 0:
                        rt.record_ops("SWARM", f"7B Strategist issued {strat['directives_issued']} adaptive directive(s)", node_id=NODE_ID)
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

            if rt.election.am_i_coordinator() and (rt.hw.get("can_vector_host") or NODE_ID == 1):
                if not rt.hw.get("thermal_throttled"):
                    rt.update_loop("vector_indexer", "running", "Indexing live leads into Vector RAG", MONITOR_INTERVAL_SEC)
                    idx_res = await rt.vector_trainer.index_pending_leads_and_train(limit=120)
                    newly_idx = int((idx_res or {}).get("newly_indexed") or 0)
                    if newly_idx > 0:
                        rt.record_ops("AI", f"Vector indexer embedded +{newly_idx} clean leads into RAG store", node_id=NODE_ID)
                    if newly_idx >= 25 or (cycles % 4 == 0 and not rt.db.get_training_metrics(limit=1)):
                        await run_live_multi_epoch_training(
                            rt.db,
                            Path(TRAIN_DIR),
                            epochs=2,
                            on_epoch_cb=lambda t: rt.emit_stream_event({"type": "training_tick", **t}),
                            hw=rt.hw,
                        )
                else:
                    rt.update_loop("vector_indexer", "cooldown", "Thermal throttle active", MONITOR_INTERVAL_SEC)
            else:
                rt.update_loop("vector_indexer", "sleeping", "Worker delegated vector indexing to Coordinator", MONITOR_INTERVAL_SEC)
        except Exception as exc:
            rt.update_loop("vector_indexer", "error", str(exc)[:80], MONITOR_INTERVAL_SEC)

        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=MONITOR_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def email_enricher_loop(rt: ClusterRuntime) -> None:
    """Dedicated non-blocking async loop for website email/social enrichment (<= 8s/site, max 2 attempts/lead)."""
    await asyncio.sleep(6.0)
    while not rt.shutting_down.is_set():
        try:
            if not (await asyncio.to_thread(rt.db.is_cluster_paused)) and not rt.hw.get("thermal_throttled"):
                rt.update_loop("email_enricher", "running", "Crawling websites missing email/socials (<=8s/site)", 25.0)
                t0 = time.time()
                res = await asyncio.to_thread(run_work_safe_email_enrichment, rt.db, 8, 2)
                scanned = int((res or {}).get("scanned") or 0)
                unlocked = int((res or {}).get("emails_unlocked") or 0) + int((res or {}).get("socials_unlocked") or 0)
                if scanned > 0:
                    rt.record_ops(
                        "ENRICH",
                        f"Crawled {scanned} sites -> +{res.get('emails_unlocked', 0)} emails, +{res.get('socials_unlocked', 0)} socials ({time.time() - t0:.1f}s)",
                        node_id=NODE_ID,
                    )
                if unlocked > 0:
                    rt.emit_stream_event(
                        {
                            "type": "log",
                            "text": f"[ENRICHER] Scanned {scanned} sites -> +{res.get('emails_unlocked', 0)} emails, +{res.get('socials_unlocked', 0)} socials",
                        }
                    )
                rt.update_loop("email_enricher", "sleeping", f"Next batch (last scanned {scanned})", 25.0)
            else:
                rt.update_loop("email_enricher", "paused", "Paused / Thermal Guard active", 25.0)
        except Exception as exc:
            rt.update_loop("email_enricher", "error", str(exc)[:80], 25.0)
        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=25.0)
        except asyncio.TimeoutError:
            pass


async def periodic_maintenance_loop(rt: ClusterRuntime) -> None:
    ticks = 0
    while not rt.shutting_down.is_set():
        ticks += 1
        try:
            peers_online = rt.election.get_online_peer_urls()
            if ticks % 6 == 0:
                await rt.sync.flush_offline_spool(peers_online)
                await rt.sync.pull_catchup_from_peers(peers_online)
                await asyncio.to_thread(rt.vault_mgr.flush_pending_spool, lambda r, item: route_lead_to_vault_folders(r, item, NODE_ID))
            if ticks % 36 == 0 and rt.election.am_i_coordinator() and (rt.hw.get("can_vector_host") or NODE_ID == 1):
                rt.update_loop("vault_archiver", "running", "Archiving Zone -> Category batches to Vault", 180.0)
                arch_res = await asyncio.to_thread(rt.storage.archive_incremental_to_vault, 2000)
                if int((arch_res or {}).get("archived_now") or 0) > 0:
                    rt.record_ops("SYNC", f"Archived +{arch_res['archived_now']} leads to {arch_res.get('cold_archive_dir', 'Vault')}", node_id=NODE_ID)
                rt.update_loop("vault_archiver", "sleeping", "Incremental sync complete", 180.0)
            elif ticks % 6 == 0:
                rt.update_loop("vault_archiver", "sleeping", "Awaiting next 3m Vault checkpoint", float(max(5, (36 - (ticks % 36)) * 5)))
            if ticks % 60 == 0:
                await asyncio.to_thread(rt.db.wal_checkpoint, "PASSIVE")
            if ticks % 720 == 0 and rt.election.am_i_coordinator():
                snap = await asyncio.to_thread(rt.vault_mgr.backup_sqlite_to_vault, DB_PATH, 3)
                if snap.get("ok"):
                    rt.record_ops("SYNC", f"Hourly SQLite snapshot synced -> {snap.get('drive')}", node_id=NODE_ID)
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
            if os.getenv("AUTO_SEED_ON_BOOT", "0") == "1" and os.getenv("SCRAPER_BRIDGE_MODE", "real") != "mock" and NODE_ID == 1 and rt.db.get_summary()["jobs"]["total"] == 0:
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
    asyncio.get_running_loop().set_default_executor(ThreadPoolExecutor(max_workers=48))
    rt = ClusterRuntime()
    runtime = rt
    await rt.redis_bus.connect()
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


@app.middleware("http")
async def lan_cluster_token_guard(request: Request, call_next):
    p = request.url.path or ""
    if p.startswith(("/api/cluster/", "/api/ai/train", "/api/ota/", "/api/vault/")):
        client_host = request.client.host if request.client else "127.0.0.1"
        tok = request.headers.get("X-Cluster-Token") or request.headers.get("x-cluster-token")
        if not is_authorized_lan_request(client_host, tok):
            return JSONResponse(status_code=401, content={"ok": False, "detail": "Missing or invalid X-Cluster-Token for remote LAN request"})
    return await call_next(request)


def require_rt() -> ClusterRuntime:
    if runtime is None:
        raise HTTPException(status_code=503, detail="Cluster node starting")
    return runtime


@app.get("/", response_class=HTMLResponse)
async def dashboard_home() -> HTMLResponse:
    swarm_idx = BASE_DIR / "static" / "swarm_ui" / "index.html"
    if swarm_idx.exists():
        return HTMLResponse(swarm_idx.read_text(encoding="utf-8"))
    return HTMLResponse((BASE_DIR / "static" / "index.html").read_text(encoding="utf-8"))


@app.get("/jarvis", response_class=HTMLResponse)
async def jarvis_lab_home() -> HTMLResponse:
    return HTMLResponse((BASE_DIR / "static" / "index.html").read_text(encoding="utf-8"))


@app.get("/assets/{asset_path:path}")
async def serve_swarm_ui_asset(asset_path: str) -> Response:
    assets_root = (BASE_DIR / "static" / "swarm_ui" / "assets").resolve()
    target = (assets_root / asset_path).resolve()
    if not assets_root.exists() or (assets_root not in target.parents and target != assets_root) or not target.is_file():
        raise HTTPException(status_code=404, detail="Asset not found")
    return FileResponse(str(target))


@app.get("/favicon.ico")
async def favicon_blank() -> Response:
    return Response(status_code=204)


@app.get("/globe", response_class=HTMLResponse)
async def globe_page() -> HTMLResponse:
    return HTMLResponse((BASE_DIR / "static" / "globe_page.html").read_text(encoding="utf-8"))


@app.get("/static/core.js")
async def serve_core_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "core.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
    )


@app.get("/static/core2d.js")
async def serve_core2d_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "core2d.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
    )


@app.get("/static/globe.js")
async def serve_globe_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "globe.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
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
    )


@app.get("/static/sfx.js")
async def serve_sfx_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "sfx.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
    )


@app.get("/static/holo_stage.js")
async def serve_holo_stage_js() -> PlainTextResponse:
    return PlainTextResponse(
        content=(BASE_DIR / "static" / "holo_stage.js").read_text(encoding="utf-8"),
        media_type="application/javascript",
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
            idle_ticks = 0
            while not rt.shutting_down.is_set():
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=0.5)
                    idle_ticks = 0
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    idle_ticks += 1
                    if idle_ticks >= 20:
                        idle_ticks = 0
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

    def _collect_status_sync() -> Dict[str, Any]:
        now_s = time.time()
        reset_before = float(getattr(rt, "_last_reset_ts", 0.0) or 0.0)
        rt.election.update_self(rt.build_self_status())
        peers_snap = rt.db.list_peers()
        nodes_snap = rt.election.get_all_nodes_snapshot(peers_snap)
        cached_heavy = getattr(rt, "_status_heavy_cache", None)
        cached_ts = float(getattr(rt, "_status_heavy_ts", 0.0) or 0.0)
        if not cached_heavy or (now_s - cached_ts) >= 2.5 or cached_ts < reset_before:
            campaigns = rt.db.get_state_campaigns("IN")
            lock_mode = rt.db.get_meta("state_lock_mode", "single_state")
            active_st = next((c["state_name"] for c in campaigns if c["status"] == "active"), "Andhra Pradesh")
            cached_heavy = {
                "summary": rt.db.get_summary(),
                "engine_matrix": rt.db.get_engine_matrix(),
                "llm_events": rt.db.get_recent_llm_events(limit=8),
                "training_stages": rt.db.get_training_stages(),
                "geo_universe": rt.db.get_geo_universe_summary(),
                "storage": rt.storage.get_status(),
                "district_estimates": estimate_district_completeness(rt.db)[:14],
                "discovered_taxonomies": rt.db.list_discovered_taxonomies(limit=15),
                "taxonomy_tree": rt.db.get_structured_taxonomy_tree(),
                "online_learnings": rt.db.get_online_learnings(limit=12),
                "training_metrics": rt.db.get_training_metrics(limit=25),
                "p2p_dialogue": rt.db.get_p2p_dialogue(limit=25),
                "state_campaigns": campaigns,
                "state_lock_mode": lock_mode,
                "pc_lock_enabled": rt.db.get_meta("pc_lock_enabled", "0") == "1",
                "node_state_map": assign_states_per_node(
                    rt.db,
                    [int(n["node_id"]) for n in nodes_snap if n.get("status") == "online"] or [NODE_ID],
                    mode=lock_mode,
                ),
                "recent_leads": rt.db.get_recent_structured_leads(limit=12),
                "active_category_breakdown": get_state_category_breakdown(rt.db, "IN", active_st),
                "running_jobs": [
                    {k: j.get(k) for k in ("state", "district", "zone", "category", "country", "assigned_node_id", "leads_found", "lat", "lng", "checkpoint_json")}
                    for j in rt.db.get_running_jobs()[:12]
                ],
                "selected_brain": get_selected_brain_model(rt.db, rt.hw),
                "roadmap": get_scrape_roadmap(rt.db),
            }
            if float(getattr(rt, "_last_reset_ts", 0.0) or 0.0) <= reset_before:
                rt._status_heavy_cache = cached_heavy
                rt._status_heavy_ts = now_s
        return {
            "ok": True,
            "self_node_id": NODE_ID,
            "coordinator_id": rt.election.get_active_coordinator_id(),
            "perf_mode": rt.perf_mode,
            "app_version": rt.app_version,
            "nodes": nodes_snap,
            **cached_heavy,
            "llm_monitor": rt.monitor_llm.last_status,
            "vector_trainer": rt.vector_trainer.get_stats(),
            "sync": rt.sync.stats,
            "redis_bus": rt.redis_bus.stats,
            "terminal_logs": rt.terminal_logs[-20:],
            "ops_feed": list(rt.ops_feed)[-30:],
            "background_loops": rt.background_loops,
        }

    return await asyncio.to_thread(_collect_status_sync)


@app.get("/api/cluster/ops-xray")
async def cluster_ops_xray() -> Dict[str, Any]:
    """Cached 5s-TTL under-the-hood Background Operations X-Ray & Stall Watchdog."""
    rt = require_rt()
    now_t = time.time()
    if rt._xray_runtime_cache and (now_t - rt._xray_runtime_cache_ts) < 5.0:
        cached = dict(rt._xray_runtime_cache)
        cached["ops_feed"] = list(rt.ops_feed)
        return cached

    def _read_xray_db_sync() -> tuple[Dict[str, Any], List[Dict[str, Any]], str, Dict[str, Any], Dict[str, Any]]:
        xray_s = rt.db.get_ops_xray_stats(5.0)
        peers_l = rt.db.list_peers()
        sel_m = get_selected_brain_model(rt.db, rt.hw)
        pool_i = rt.vault_mgr.get_storage_pool_status()
        delta_i = count_hard_example_deltas(rt.storage.cold_dir)
        return xray_s, peers_l, sel_m, pool_i, delta_i

    db_xray, peers_l, selected_m, pool_info, delta_info = await asyncio.to_thread(_read_xray_db_sync)
    try:
        du = shutil.disk_usage(str(rt.storage.cold_dir if rt.storage.cold_dir.exists() else BASE_DIR))
        vault_free_gb = round(du.free / (1024 ** 3), 2)
    except Exception:
        vault_free_gb = 0.0

    loops_out: Dict[str, Any] = {}
    for lname, linfo in rt.background_loops.items():
        age_sec = round(max(0.0, now_t - float(linfo.get("last_tick_ts") or now_t)), 1)
        st = str(linfo.get("status") or "idle")
        is_stalled = (st in ("running", "sleeping") and age_sec > 90.0)
        loops_out[lname] = {**linfo, "age_sec": age_sec, "stalled": is_stalled}

    try:
        loaded_models = await get_loaded_ollama_models()
    except Exception:
        loaded_models = []

    nodes = rt.election.get_all_nodes_snapshot(peers_l)
    nodes_hw = [
        {
            "node_id": n.get("node_id"),
            "online": bool(n.get("online")),
            "cpu_pct": (n.get("hardware") or {}).get("cpu_pct", 0),
            "ram_avail_gb": (n.get("hardware") or {}).get("ram_avail_gb", 0),
            "gpu_temp_c": (n.get("hardware") or {}).get("gpu_temp_c", 0),
            "gpu_name": (n.get("hardware") or {}).get("gpu_name", "CPU"),
        }
        for n in nodes
    ]

    wal_i = db_xray.get("wal_info", {})
    qc = db_xray.get("quality_counters", {})
    swarm_snap = rt.swarm.snapshot()
    cluster_lpm = round(sum(float(n.get("leads_per_min") or 0.0) for n in nodes), 1)
    payload = {
        "ok": True,
        "cached_at": now_t,
        "background_loops": loops_out,
        "ops_feed": list(rt.ops_feed),
        "tiers": db_xray.get("tiers", []),
        "quality_counters": qc,
        "wal_info": wal_i,
        "sqlite_db_mb": wal_i.get("db_mb", 0.0),
        "sqlite_wal_mb": wal_i.get("wal_mb", 0.0),
        "vault_free_gb": vault_free_gb,
        "active_vault_root": pool_info["active_vault_root"],
        "storage_pool": pool_info["storage_pool"],
        "spillover_events_count": pool_info["spillover_events_count"],
        "pending_spool_rows": pool_info["pending_spool_rows"],
        "offline_sync_spool_batches": rt.sync.offline_spool_count(),
        "india_engine_alignment": get_aligned_engines_for_country("IN", tier=1),
        "active_ollama_model": selected_m,
        "loaded_ollama_models": loaded_models,
        "nodes_hw": nodes_hw,
        "swarm": {
            "leads_per_min_cluster": cluster_lpm,
            "active_exit_ips": swarm_snap["active_exit_ips"],
            "engine_cooldowns_by_ip": swarm_snap["engine_cooldowns_by_ip"],
            "quadrants_split_count": swarm_snap["quadrants_split_count"],
            "categories_pruned_count": swarm_snap["categories_pruned_count"],
            "escalations_3b_to_7b": swarm_snap["escalations_3b_to_7b"],
            "work_steals_count": max(int(swarm_snap["work_steals_count"]), int(qc.get("work_steals_count") or 0)),
            "wal_checkpoints_count": int(qc.get("wal_checkpoints_count") or 0),
            "hot_cache_size": int(qc.get("hot_cache_size") or 0),
            "delta_examples_count": int(delta_info.get("delta_examples_count") or 0),
            "ready_for_retrain": bool(delta_info.get("ready_for_retrain")),
        },
    }
    rt._xray_runtime_cache = payload
    rt._xray_runtime_cache_ts = now_t
    return payload


@app.post("/api/cluster/tune")
async def tune_cluster(body: TuneBody) -> Dict[str, Any]:
    rt = require_rt()
    rt.perf_mode = body.perf_mode
    rt.override_slots = body.worker_slots
    rt.override_concurrency = body.engine_concurrency
    rt.override_heap_mb = body.node_heap_mb
    rt.hw = await asyncio.to_thread(rt.sample_hw)
    rt.emit_stream_event(
        {"type": "log", "text": f"[TUNER] Node #{NODE_ID} switched to '{rt.perf_mode}' (slots={rt.hw['worker_slots']}, conc={rt.hw['engine_concurrency']}, heap={rt.hw['node_heap_mb']}MB)"}
    )
    if body.propagate:
        async with httpx.AsyncClient(timeout=httpx.Timeout(2.0, connect=0.8)) as client:
            await asyncio.gather(
                *[
                    client.post(
                        f"{u}/api/cluster/tune",
                        json={**body.model_dump(), "propagate": False},
                        headers={"X-Cluster-Token": CLUSTER_TOKEN},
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
    """Detaches a Python restart helper that waits until port PORT is actually free before spawning uvicorn (prevents WinError 10048)."""
    async def _restart_task() -> None:
        await asyncio.sleep(delay_sec)
        try:
            rt = runtime
            if rt is not None:
                rt.shutting_down.set()
                rt.worker_stop_event.set()
                rt.sidecar.stop()
        except Exception:
            pass
        try:
            helper = (
                "import socket, subprocess, sys, time; "
                f"port={int(PORT)}; host={HOST!r}; cwd={str(BASE_DIR)!r}; "
                "time.sleep(1.2); "
                "deadline = time.time() + 18.0; "
                "free = False; "
                "\nwhile time.time() < deadline:\n"
                "    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)\n"
                "    try:\n"
                "        s.bind(('127.0.0.1', port))\n"
                "        free = True\n"
                "        s.close()\n"
                "        break\n"
                "    except OSError:\n"
                "        s.close()\n"
                "        time.sleep(0.4)\n"
                "flags = (getattr(subprocess, 'DETACHED_PROCESS', 0x00000008) | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0x00000200)) if sys.platform == 'win32' else 0; "
                "subprocess.Popen([sys.executable, '-m', 'uvicorn', 'node:app', '--host', host, '--port', str(port)], cwd=cwd, creationflags=flags)"
            )
            flags = (getattr(subprocess, "DETACHED_PROCESS", 0x00000008) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)) if os.name == "nt" else 0
            subprocess.Popen([sys.executable, "-c", helper], cwd=str(BASE_DIR), creationflags=flags)
        except Exception:
            pass
        os.kill(os.getpid(), signal.SIGTERM)

    asyncio.create_task(_restart_task())


@app.post("/api/p2p/adopt")
async def adopt_peer_node(body: AdoptPeerBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """Reconfigures an isolated PC onto its assigned cluster NODE_ID and joins the coordinator cleanly."""
    verify_api_key(x_api_key)
    rt = require_rt()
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
    for raw_ln in existing_lines:
        ln = raw_ln.lstrip("\ufeff")
        if "=" in ln and not ln.strip().startswith("#"):
            k = ln.split("=", 1)[0].strip()
            if k in seen_keys:
                continue
            seen_keys.add(k)
            if k in overrides:
                new_lines.append(f"{k}={overrides[k]}")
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


@app.post("/api/p2p/heartbeat")
@app.post("/api/cluster/heartbeat")
async def receive_heartbeat(body: HeartbeatBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    req_url = str(body.node_url or "").strip().rstrip("/")
    if int(body.node_id) == NODE_ID and req_url and req_url != NODE_URL:
        raise HTTPException(status_code=409, detail=f"Node ID #{NODE_ID} collision from {req_url}; use /api/p2p/join.")
    rt.election.record_heartbeat(body.model_dump())
    if body.exit_ip_hash:
        rt.swarm.update_node_exit_ip(int(body.node_id), body.exit_ip_hash)
    hw = body.hardware or {}

    def _hb_db_sync() -> tuple[float, int, str, List[Dict[str, Any]], List[Dict[str, Any]]]:
        rt.db.upsert_peer(
            body.node_id,
            body.node_url,
            str(hw.get("mac_addr") or ""),
            str(hw.get("device_class") or hw.get("machine_role") or "desktop-pc"),
            str(hw.get("gpu_name") or ""),
            str(hw.get("gpu_vendor") or "cpu"),
            list(hw.get("capabilities") or []),
        )
        sf = float((rt.db.get_meta("sync_floor_ts", "0")) or 0.0)
        if int(body.node_id) == 1 and float(body.sync_floor_ts or 0.0) > sf:
            sf = float(body.sync_floor_ts)
            rt.db.set_meta("sync_floor_ts", str(sf))
        ep = int((rt.db.get_meta("cluster_epoch", "1")) or 1)
        lm = str((rt.db.get_meta("state_lock_mode", "single_state")) or "single_state")
        aj: List[Dict[str, Any]] = []
        if rt.election.am_i_coordinator() and int(body.node_id) != NODE_ID:
            aj = rt.db.get_my_assigned_jobs(int(body.node_id), 10)
        dirs = rt.db.get_cluster_directives(8)
        return sf, ep, lm, aj, dirs

    self_floor, active_epoch, lock_mode, assigned_jobs, directives = await asyncio.to_thread(_hb_db_sync)
    rt.election.record_heartbeat(body.model_dump())
    return {
        "ok": True,
        "ack_from": NODE_ID,
        "coordinator_id": rt.election.get_active_coordinator_id(),
        "sync_floor_ts": self_floor,
        "cluster_epoch": active_epoch,
        "server_now": now_epoch(),
        "state_lock_mode": lock_mode,
        "assigned_jobs": assigned_jobs,
        "cooldown_engines_by_ip": rt.swarm.get_cooldowns_for_ip(body.exit_ip_hash),
        "directives": directives,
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
    if int(body.from_node_id or 0) > 0 and int(body.from_node_id) != NODE_ID:
        rt.election.touch_peer(int(body.from_node_id))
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
    src_nid = int(body.from_node_id or 0)
    if src_nid > 0 and src_nid != NODE_ID:
        rt.election.touch_peer(src_nid)
    active_epoch = int((await asyncio.to_thread(rt.db.get_meta, "cluster_epoch", "1")) or 1)
    if int(body.cluster_epoch or 0) > 0 and int(body.cluster_epoch) != active_epoch:
        return {
            "ok": False,
            "epoch_mismatch": True,
            "cluster_epoch": active_epoch,
            "sync_floor_ts": float((await asyncio.to_thread(rt.db.get_meta, "sync_floor_ts", "0")) or 0.0),
        }
    if body.batch_id and not (await asyncio.to_thread(rt.db.check_and_record_sync_batch, body.batch_id, src_nid, int(body.local_seq or 0))):
        return {"ok": True, "duplicate_batch": True, "merged_jobs": 0, "merged_leads": 0}
    stamped_leads = [
        ({**l, "node_id": int(l.get("node_id") or src_nid or 0)} if isinstance(l, dict) else l)
        for l in (body.leads or [])
    ]
    mj, ml = await asyncio.to_thread(
        rt.db.merge_sync_deltas,
        body.jobs,
        stamped_leads,
        float(body.sender_now or 0.0),
    )
    if src_nid > 0 and src_nid != NODE_ID:
        rt.election.touch_peer(src_nid)
    if ml > 0:
        rt._status_heavy_ts = 0.0
        rt._xray_runtime_cache_ts = 0.0
        rt.sync.stats["replicated_leads"] = int(rt.sync.stats.get("replicated_leads") or 0) + ml
        rt.sync.stats["last_sync_at"] = now_epoch()
        skew_s = round(time.time() - float(body.sender_now), 1) if float(body.sender_now or 0.0) > 1_000_000_000.0 else 0.0
        skew_txt = f" | clock skew {skew_s:+.1f}s compensated" if body.sender_now else ""
        s0 = next((x for x in stamped_leads if isinstance(x, dict) and x.get("name")), {})
        rt.update_loop("sync_push", "running", f"Merged +{ml} leads from PC #{src_nid or '?'}", 0.0)
        rt.record_ops("SYNC", f"Received +{ml} leads from PC #{src_nid or '?'} ({s0.get('state') or ''}/{s0.get('zone') or 'Zone'}){skew_txt}", node_id=src_nid or NODE_ID)
        rt.emit_stream_event(
            {
                "type": "lead_pulse",
                "node_id": src_nid or NODE_ID,
                "country": s0.get("country") or "IN",
                "zone": s0.get("zone") or "",
                "category": s0.get("category") or "",
                "lat": float(s0.get("lat") or 0.0),
                "lng": float(s0.get("lng") or 0.0),
                "added": ml,
                "sample": s0.get("name") or s0.get("zone") or f"PC #{src_nid}",
            }
        )
        rt.emit_stream_event(
            {
                "type": "log",
                "ts": now_epoch(),
                "text": f"[PC #{src_nid or '?'} SYNC +{ml}] {s0.get('zone') or 'Zone'} ({s0.get('category') or 'Leads'}) -> SQLite WAL",
            }
        )
    return {"ok": True, "merged_jobs": mj, "merged_leads": ml}


@app.get("/api/sync/pull")
async def sync_pull(
    since: float = Query(default=0.0),
    limit: int = Query(default=1000, le=2000),
    x_api_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    deltas = await asyncio.to_thread(rt.db.get_deltas_since, since, limit)
    return {"ok": True, "server_now": now_epoch(), **deltas}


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
    lk = rt._op_locks["epoch_train"]
    if lk.locked():
        return {"ok": False, "already_running": True, "error": "Epoch training already in progress."}
    async with lk:
        ep_count = body.epochs if body else 2
        rt.update_loop("qlora_trainer", "running", f"Running {ep_count}-epoch vector neural fit", 0.0)
        res = await run_live_multi_epoch_training(
            rt.db,
            Path(TRAIN_DIR),
            epochs=max(1, min(12, ep_count)),
            on_epoch_cb=lambda t: rt.emit_stream_event({"type": "training_tick", **t}),
            hw=rt.hw,
        )
        rt.update_loop("qlora_trainer", "completed" if res.get("ok") else "idle", f"Last val_acc={res.get('final_val_acc', '--')}%", 0.0)
        if res.get("ok"):
            rt.record_ops("AI", f"Epoch training ({res['epochs_completed']}ep) -> Acc {res['final_val_acc']}% / Loss {res['final_loss']}", node_id=NODE_ID)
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
    rt.hw = await asyncio.to_thread(rt.sample_hw)
    await asyncio.to_thread(rt.db.wal_checkpoint, "TRUNCATE")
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
        rt._last_reset_ts = time.time()
        rt._status_heavy_cache = None
        rt._status_heavy_ts = 0.0
        rt._xray_runtime_cache = None
        rt._xray_runtime_cache_ts = 0.0
        keep = get_selected_brain_model(rt.db, rt.hw)
        try:
            ollama_res = (await asyncio.wait_for(enforce_single_ollama_model(keep), timeout=6.0)) if propagate else {"unloaded": []}
        except asyncio.TimeoutError:
            ollama_res = {"unloaded": []}
        rt.perf_mode = "work_safe"
        rt.override_slots = 1
        rt.hw = await asyncio.to_thread(rt.sample_hw)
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
    lk = rt._op_locks["code_train"]
    if lk.locked():
        return {"ok": False, "already_running": True, "error": "Codebase training already running."}
    async with lk:
        rt.update_loop("qlora_trainer", "running", "Training codebase + 12-engine curriculum", 0.0)
        res = await run_full_code_and_repo_training(
            rt.db,
            rt.vector_trainer,
            Path(TRAIN_DIR),
            rt.hw,
            log_cb=lambda m: rt.emit_stream_event({"type": "log", "text": m}),
        )
        rt.record_ops("AI", f"Codebase curriculum studied {res.get('modules_learned', 0)} modules -> {res.get('target_model')}", node_id=NODE_ID)
        rt.update_loop("qlora_trainer", "idle", "Code curriculum complete", 0.0)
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
    clean = summary.get("clean_leads") or {}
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
    lk = rt._op_locks["state_sweep"]
    if lk.locked():
        return {"ok": False, "already_running": True, "error": "State sweep already queueing."}
    async with lk:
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
        rt.record_ops("SCRAPE", f"State Sweep locked: {body.state_name} ({res['zones_targeted']} zones x {res['categories_per_zone']} cats)", node_id=NODE_ID)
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
    lk = rt._op_locks["compile_brain"]
    if lk.locked() or not rt.db.acquire_cluster_lock("gguf_merge", f"node_{NODE_ID}", ttl_sec=600.0):
        raise HTTPException(status_code=409, detail="Master Brain / GGUF merge lock already held.")
    try:
        async with lk:
            b = body or TransferKnowledgeBody()
            res = await transfer_knowledge_to_model(
                rt.db,
                rt.vector_trainer,
                Path(TRAIN_DIR),
                rt.hw,
                base_model=b.base_model,
                target_alias=b.target_alias,
            )
            rt.record_ops("AI", f"Compiled Master Brain '{res.get('target_model')}' from {res.get('categories_transferred')} categories", node_id=NODE_ID)
            rt.emit_stream_event(
                {"type": "log", "text": f"[KNOWLEDGE TRANSFER] Distilled {res['categories_transferred']} Google categories & vectors onto {res['base_model']} -> {res['target_model']}"}
            )
            rt.narrate_proactively(
                f"Knowledge distillation finished. Transferred {res['categories_transferred']} Google categories and {res['vectors_indexed']} vectors into {res['target_model']}.",
                force=True,
            )
            return res
    finally:
        rt.db.release_cluster_lock("gguf_merge", f"node_{NODE_ID}")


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

    sel_norm = str(selected or "").strip().lower()
    inventory: List[Dict[str, Any]] = []
    for m in installed:
        nm = str(m.get("name") or "")
        nm_norm = nm.lower()
        is_selected = bool(sel_norm and (nm_norm == sel_norm or nm_norm == f"{sel_norm}:latest" or f"{nm_norm}:latest" == sel_norm))
        is_hot = nm_norm in hot_names
        is_custom = any(k in nm_norm for k in ("scraper", "jarvis"))
        inventory.append({
            "name": nm,
            "role": "Custom Distilled Scraper Brain" if is_custom else "Primary LLM Reasoning Core",
            "quant": m.get("quantization_level") or "Q4_K_M",
            "params": m.get("parameter_size") or ("7B" if "7b" in nm_norm else "3B" if "3b" in nm_norm else "1.5B"),
            "size_gb": float(m.get("size_gb") or 0.0),
            "status": "ACTIVE IN VRAM" if is_hot else ("SELECTED" if is_selected else "STANDBY"),
            "hot": is_hot,
            "selected": is_selected,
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

    return {
        "ok": True,
        "selected_model": selected,
        "models_inventory": inventory,
        "quantization_pipeline": quant_pipeline,
        "corpus_mix": {
            "leads_pct": 40,
            "code_curriculum_pct": 40,
            "general_replay_pct": 20,
            "splits": audit.get("gold_splits") or {"train": 0, "val": 0, "test": 0},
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
    lk = rt._op_locks["qlora_train"]
    if lk.locked() or not rt.db.acquire_cluster_lock("qlora_train", f"node_{NODE_ID}", ttl_sec=7200.0):
        raise HTTPException(status_code=409, detail="QLoRA training lock held — concurrent run rejected.")
    try:
        async with lk:
            b = body or TrainOwnModelBody()
            safe_epochs = max(1, min(2, int(b.epochs or 2)))  # Anti-JSON-Zombie cap (max 2 epochs)
            b = b.model_copy(update={"epochs": safe_epochs})
            rt.update_loop("qlora_trainer", "running", f"Dispatching QLoRA ({safe_epochs}ep, {b.quant_type})", 0.0)
            try:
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
                                "epochs": safe_epochs,
                                "max_steps": b.max_steps,
                                "dry_run": b.dry_run,
                            },
                        )
                        data = r.json() if r.status_code == 200 else {"ok": False, "error": f"Worker HTTP {r.status_code}"}
                    await rt.peer_comms.broadcast_agent_note(
                        [t_url],
                        int(cuda_peer["node_id"]),
                        "qlora_train",
                        f"Commander dispatched Gold 40/40/20 QLoRA ({safe_epochs}ep) to PC #{cuda_peer['node_id']} ({cuda_peer.get('hardware', {}).get('gpu_name')}).",
                        emit_cb=rt.emit_stream_event,
                    )
                    rt.record_ops("AI", f"Dispatched QLoRA ({safe_epochs}ep {b.quant_type}) -> PC #{cuda_peer['node_id']}", node_id=int(cuda_peer["node_id"]))
                    rt.update_loop("qlora_trainer", "completed" if data.get("ok") else "error", f"Remote PC #{cuda_peer['node_id']}: {data.get('status', 'done')}", 0.0)
                    return {"ok": bool(data.get("ok")), "target_node_id": cuda_peer["node_id"], "target_url": t_url, **data}
                res = await asyncio.to_thread(
                    launch_custom_model_training,
                    rt.storage.cold_dir,
                    b.base_model,
                    b.quant_type,
                    safe_epochs,
                    b.max_steps,
                    b.dry_run,
                )
                rt.update_loop("qlora_trainer", "completed" if res.get("ok") else "idle", f"Local QLoRA: {res.get('status', 'done')}", 0.0)
                return res
            except Exception as exc:
                rt.update_loop("qlora_trainer", "error", str(exc)[:80], 0.0)
                raise
    finally:
        rt.db.release_cluster_lock("qlora_train", f"node_{NODE_ID}")


@app.post("/api/ai/train-own-model")
async def ai_train_own_model_route(body: Optional[TrainOwnModelBody] = None) -> Dict[str, Any]:
    rt = require_rt()
    lk = rt._op_locks["qlora_train"]
    acquired_db = await asyncio.to_thread(rt.db.acquire_cluster_lock, "qlora_train", f"node_{NODE_ID}", 7200.0)
    if lk.locked() or not acquired_db:
        if acquired_db:
            await asyncio.to_thread(rt.db.release_cluster_lock, "qlora_train", f"node_{NODE_ID}")
        raise HTTPException(status_code=409, detail="QLoRA training lock held — concurrent run rejected.")
    try:
        async with lk:
            b = body or TrainOwnModelBody()
            safe_epochs = max(1, min(2, int(b.epochs or 2)))
            res = await asyncio.to_thread(
                launch_custom_model_training,
                rt.storage.cold_dir,
                b.base_model,
                b.quant_type,
                safe_epochs,
                b.max_steps,
                b.dry_run,
            )
            if res.get("ok") and not b.dry_run:
                rt.record_ops("AI", f"Own QLoRA ({safe_epochs}ep {b.quant_type}) finished cleanly", node_id=NODE_ID)
                rt.emit_stream_event({"type": "log", "text": f"[OWN AI MODEL] Finished QLoRA/GGUF step ({b.base_model} {b.quant_type})"})
            return res
    finally:
        await asyncio.to_thread(rt.db.release_cluster_lock, "qlora_train", f"node_{NODE_ID}")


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
async def jarvis_chat(body: JarvisChatBody) -> Dict[str, Any]:
    rt = require_rt()
    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
    return await rt.jarvis.chat(
        body.message,
        body.session_id,
        nodes,
        rt.hw,
        action_runner=lambda intent: _run_jarvis_action(rt, intent),
        peer_urls=rt.election.get_online_peer_urls(),
    )


@app.post("/api/jarvis/chat-stream")
async def jarvis_chat_stream(body: JarvisChatBody) -> StreamingResponse:
    rt = require_rt()
    nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())

    async def event_stream():
        async for ev in rt.jarvis.stream_chat(
            body.message,
            body.session_id,
            nodes,
            rt.hw,
            action_runner=lambda intent: _run_jarvis_action(rt, intent),
            peer_urls=rt.election.get_online_peer_urls(),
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


@app.get("/api/ota/manifest.json")
async def ota_model_manifest() -> Dict[str, Any]:
    """Pull-based SHA-256 OTA manifest keyed by VRAM tier (<=8GB 3B vs >=12GB 7B)."""
    rt = require_rt()
    models_dir = rt.storage.cold_dir / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    mf_path = models_dir / "Modelfile.scraper-ai-custom"
    mf_sha = hashlib.sha256(mf_path.read_bytes()).hexdigest() if mf_path.is_file() else ""

    reports = sorted(models_dir.glob("run_*/holdout_report.json"), key=lambda p: p.stat().st_mtime)
    holdout_summary = {}
    if reports:
        try:
            holdout_summary = json.loads(reports[-1].read_text(encoding="utf-8"))
        except Exception:
            holdout_summary = {}

    entries: List[Dict[str, Any]] = []
    for gf in sorted(models_dir.glob("*.gguf")):
        h = hashlib.sha256()
        with gf.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                h.update(chunk)
        vram_tier = "7b_12gb_plus" if "7b" in gf.name.lower() else "3b_8gb_or_less"
        entries.append(
            {
                "filename": gf.name,
                "vram_tier": vram_tier,
                "size_bytes": gf.stat().st_size,
                "sha256": h.hexdigest(),
                "modelfile": mf_path.name if mf_path.is_file() else "",
                "modelfile_template_sha256": mf_sha,
                "download_url": f"/api/ota/download/{gf.name}",
            }
        )
    return {
        "ok": True,
        "version": rt.app_version,
        "cluster_epoch": int(rt.db.get_meta("cluster_epoch", "1") or 1),
        "holdout_report": holdout_summary,
        "models": entries,
    }


@app.get("/api/ota/download/{filename}")
async def ota_model_download(filename: str, request: Request) -> Response:
    """HTTP Range-resumable download endpoint for verified .gguf / Modelfile artifacts."""
    rt = require_rt()
    if "/" in filename or "\\" in filename or ".." in filename or Path(filename).name != filename:
        raise HTTPException(status_code=400, detail="Invalid filename (path traversal rejected)")
    if not (filename.lower().endswith(".gguf") or filename.startswith("Modelfile.")):
        raise HTTPException(status_code=400, detail="Only .gguf or Modelfile artifacts may be downloaded")

    target = (rt.storage.cold_dir / "models" / filename).resolve()
    models_root = (rt.storage.cold_dir / "models").resolve()
    if not str(target).startswith(str(models_root)) or not target.is_file():
        raise HTTPException(status_code=404, detail=f"OTA artifact '{filename}' not found")

    total = target.stat().st_size
    range_hdr = request.headers.get("range") or request.headers.get("Range")
    if range_hdr and range_hdr.startswith("bytes="):
        spec = range_hdr[len("bytes=") :].split(",", 1)[0].strip()
        parts = spec.split("-", 1)
        try:
            start = int(parts[0]) if parts[0] else 0
            end = int(parts[1]) if len(parts) > 1 and parts[1] else (total - 1)
        except ValueError:
            raise HTTPException(status_code=416, detail="Malformed Range header")
        if start < 0 or end >= total or start > end:
            raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")
        length = end - start + 1
        with target.open("rb") as fh:
            fh.seek(start)
            chunk = fh.read(length)
        return Response(
            content=chunk,
            status_code=206,
            media_type="application/octet-stream",
            headers={
                "Content-Range": f"bytes {start}-{end}/{total}",
                "Accept-Ranges": "bytes",
                "Content-Length": str(length),
            },
        )

    return FileResponse(
        path=str(target),
        filename=filename,
        media_type="application/octet-stream",
        headers={"Accept-Ranges": "bytes"},
    )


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
    lk = rt._op_locks["ota_push"]
    if lk.locked() or not rt.db.acquire_cluster_lock("ota_publish", f"node_{NODE_ID}", ttl_sec=120.0):
        raise HTTPException(status_code=409, detail="Wi-Fi OTA publish lock already held.")
    try:
        async with lk:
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
                                headers={"X-API-Key": API_KEY, "X-Cluster-Token": CLUSTER_TOKEN},
                            )
                            for u in peers
                        ],
                        return_exceptions=True,
                    )
                    for u, r in zip(peers, resps):
                        results.append({"peer": u, "ok": isinstance(r, httpx.Response) and r.status_code == 200})
            rt.record_ops("SYNC", f"Wi-Fi OTA v{ver} pushed to {len(peers)} peer(s)", node_id=NODE_ID)
            rt.emit_stream_event({"type": "log", "text": f"[OTA FLEET] Pushed bundle v{ver} to {len(peers)} peer(s)."})
            return {"ok": True, "version": ver, "signature": sig, "peers_updated": results}
    finally:
        rt.db.release_cluster_lock("ota_publish", f"node_{NODE_ID}")


@app.post("/api/cluster/swarm-signal")
async def cluster_swarm_signal(body: SwarmSignalBody) -> Dict[str, Any]:
    rt = require_rt()
    ip_h = str(body.exit_ip_hash or rt.exit_ip_hash or "router_shared_default")
    sig = rt.swarm.report_cooldown(ip_h, body.engine, duration_sec=body.duration_sec, source_node=body.source_node, reason=body.reason)
    rt.record_ops("SWARM", f"Exit-IP {ip_h[:8]} cooled '{body.engine}' ({int(body.duration_sec)}s) -> pivot {sig['pivots'][:3]}", node_id=body.source_node)
    return {"ok": True, **sig}


@app.post("/api/cluster/classify-batch")
async def cluster_classify_batch(body: ClassifyBatchBody) -> Dict[str, Any]:
    rt = require_rt()
    m = str(rt.hw.get("llm_model") or "qwen2.5:3b")
    res = await classify_batch_with_3b(body.leads, ollama_url=os.getenv("OLLAMA_URL", "http://127.0.0.1:11434"), model_name=m)
    return {"ok": True, "count": len(res), "results": res}


@app.post("/api/cluster/ai-escalate")
async def cluster_ai_escalate(body: AiEscalateBody) -> Dict[str, Any]:
    rt = require_rt()
    model_7b = get_selected_brain_model(rt.db, rt.hw)
    resolved = await escalate_low_confidence_to_7b(
        body.items,
        rt.db,
        ollama_url=os.getenv("OLLAMA_URL", "http://127.0.0.1:11434"),
        model_name=model_7b,
        vault_dir=rt.storage.cold_dir,
    )
    if resolved:
        rt.swarm.inc_counter("escalations_3b_to_7b", len(resolved))
        rt.record_ops("SWARM", f"7B Commander resolved {len(resolved)} low-confidence 3B edge case(s) + logged delta training row", node_id=NODE_ID)
    delta_info = await asyncio.to_thread(count_hard_example_deltas, rt.storage.cold_dir)
    return {"ok": True, "resolved": resolved, **delta_info}


@app.get("/api/cluster/directives")
async def cluster_directives() -> Dict[str, Any]:
    rt = require_rt()
    dirs = await asyncio.to_thread(rt.db.get_cluster_directives, 20)
    return {"ok": True, "directives": dirs, "swarm": rt.swarm.snapshot()}


@app.post("/api/cluster/edge-lease")
async def cluster_edge_lease(worker_id: str = Query(default="edge_browser")) -> Dict[str, Any]:
    rt = require_rt()
    picks, _ = await asyncio.to_thread(rt.db.lease_jobs_batch, 99, 1, "", 180.0)
    return {"ok": True, "worker_id": worker_id, "jobs": picks}


@app.post("/api/cluster/edge-submit")
async def cluster_edge_submit(body: EdgeSubmitBody) -> Dict[str, Any]:
    rt = require_rt()
    res = await asyncio.to_thread(rt.db.flush_bulk_leads, body.leads, 99, body.job_id, 100)
    if body.job_id and body.mark_completed:
        await asyncio.to_thread(rt.db.flush_batch_and_checkpoint, body.job_id, 99, [], {"stage": "completed", "worker": body.worker_id}, "completed")
    rt.record_ops("SWARM", f"Edge '{body.worker_id}' submitted +{res['new']} new, {res['merged']} merged leads", node_id=NODE_ID)
    return {"ok": True, **res}


@app.post("/api/storage/export-gold")
async def storage_export_gold(min_quality: float = Query(default=45.0), state: str = Query(default="")) -> Dict[str, Any]:
    rt = require_rt()
    out_dir = Path(rt.storage.cold_dir) / "gold_export"
    res = await asyncio.to_thread(export_gold_dataset, rt.db, out_dir, float(min_quality), "", state)
    rt.record_ops("SYNC", f"Gold B2B Export -> {res.get('total_genuine_leads', 0)} verified leads across {res.get('partitions_count', 0)} partitions", node_id=NODE_ID)
    return {k: v for k, v in res.items() if k != "partitions"}


@app.get("/api/vault/tree")
async def vault_tree_route() -> Dict[str, Any]:
    rt = require_rt()
    roots = await asyncio.to_thread(rt.vault_mgr.get_all_vault_roots)
    return await asyncio.to_thread(build_vault_tree, roots, 10.0)


@app.get("/api/cluster/engines-health")
async def cluster_engines_health(live: int = Query(default=0)) -> Dict[str, Any]:
    return await asyncio.to_thread(run_live_india_engine_audit, bool(live == 1))


@app.get("/api/campaign/pin-gaps")
async def campaign_pin_gaps(limit: int = Query(default=100, le=500)) -> Dict[str, Any]:
    rt = require_rt()
    return await asyncio.to_thread(rt.db.get_pin_coverage_gaps, 3, limit)


@app.post("/api/campaign/queue-pin-gaps")
async def campaign_queue_pin_gaps(limit: int = Query(default=50, le=300)) -> Dict[str, Any]:
    rt = require_rt()
    res = await asyncio.to_thread(rt.db.queue_pin_gap_jobs, limit)
    if res.get("queued_pin_gap_jobs", 0) > 0:
        rt.record_ops("SWARM", f"Queued {res['queued_pin_gap_jobs']} Layer-3 6-digit PIN gap closure job(s)", node_id=NODE_ID)
    return res


@app.get("/api/vault/export")
async def vault_export_route(
    state: str = Query(default=""),
    district: str = Query(default=""),
    zone: str = Query(default=""),
    fmt: str = Query(default="csv"),
) -> Response:
    rt = require_rt()
    roots = await asyncio.to_thread(rt.vault_mgr.get_all_vault_roots)
    raw_bytes, fname, ctype = await asyncio.to_thread(
        export_vault_folder_filtered,
        roots,
        state,
        district,
        zone,
        fmt,
    )
    return Response(
        content=raw_bytes,
        media_type=ctype,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.post("/api/vault/ingest-raw")
async def vault_ingest_raw(body: ClassifyBatchBody) -> Dict[str, Any]:
    rt = require_rt()
    pushed = await rt.redis_bus.publish_raw_leads(body.leads, meta={"node_id": NODE_ID})
    return {"ok": True, "queued_raw": pushed, "bus_mode": rt.redis_bus.stats.get("mode")}


@app.post("/api/vault/drain-raw")
async def vault_drain_raw(batch_size: int = Query(default=100)) -> Dict[str, Any]:
    rt = require_rt()
    items = await rt.redis_bus.consume_raw_batch("sorter_manual", count=batch_size)
    sorted_cnt = 0
    oob_cnt = 0
    quarantined_cnt = 0
    for item in items:
        lead = item.get("lead") if isinstance(item, dict) else None
        if not isinstance(lead, dict):
            continue
        meta = item.get("meta") or {}
        res = await asyncio.to_thread(route_lead_to_vault_folders, rt.storage.cold_dir, lead, int(meta.get("node_id") or NODE_ID))
        if res.get("bucket") == "sorted":
            sorted_cnt += 1
            if res.get("oob_path"):
                oob_cnt += 1
            await rt.redis_bus.publish_live_lead({**res["lead"], "node_id": int(meta.get("node_id") or NODE_ID)})
        else:
            quarantined_cnt += 1
    return {"ok": True, "consumed": len(items), "sorted": sorted_cnt, "oob_rescued": oob_cnt, "quarantined": quarantined_cnt}


@app.get("/api/cluster/live-leads-recent")
async def live_leads_recent(limit: int = Query(default=200)) -> Dict[str, Any]:
    rt = require_rt()
    streamed = rt.redis_bus.recent_live_leads(limit=limit)
    db_recent = await asyncio.to_thread(rt.db.get_recent_structured_leads, limit)
    seen = {str(x.get("id") or "") for x in streamed if x.get("id")}
    merged = list(streamed) + [r for r in db_recent if str(r.get("id") or "") not in seen]
    return {"ok": True, "leads": merged[:limit], "bus_mode": rt.redis_bus.stats.get("mode")}


@app.get("/api/cluster/live-leads-stream")
async def live_leads_stream(request: Request) -> StreamingResponse:
    rt = require_rt()
    q = rt.redis_bus.subscribe_live()

    async def gen():
        try:
            for item in rt.redis_bus.recent_live_leads(limit=30):
                yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"
            while not rt.shutting_down.is_set():
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=2.0)
                    yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            rt.redis_bus.unsubscribe_live(q)

    return StreamingResponse(gen(), media_type="text/event-stream")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("node:app", host=HOST, port=PORT, log_level="info")
