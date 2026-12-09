"""
windows-cluster/node.py
All-Master Unlimited-Node Peer-to-Peer Cluster (Desktops + Laptops + Mobiles).
Integrates SQLite WAL, Multi-GPU Hardware & Thermal Guard, TLS Sidecar Supervisor (:5003),
12-Engine Bridge, Small Monitor LLM, Vector DB RAG + CUDA Trainer, Wake-on-LAN, and Live UI.
"""

from __future__ import annotations

import asyncio
import json
import os
import signal
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.responses import HTMLResponse, PlainTextResponse
from pydantic import BaseModel

from db import ClusterDB, now_epoch
from election import ClusterElectionState, send_wake_on_lan
from hardware import get_hardware_telemetry
from llm_monitor import LocalMonitorLLM
from llm_trainer import LocalVectorTrainer
from scraper_hook import run_scraper_engine
from seed_jobs import seed_cluster_jobs
from sidecar_supervisor import TlsSidecarSupervisor
from sync import PeerSyncManager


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
    hardware: Dict[str, Any] = {}


class JoinBody(BaseModel):
    node_id: Optional[int] = None
    node_url: str
    mac_addr: str = ""
    device_class: str = "desktop-pc"
    gpu_name: str = ""
    gpu_vendor: str = "cpu"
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
        self.hw: Dict[str, Any] = get_hardware_telemetry(MACHINE_ROLE, UPS_MIN_BATTERY_PCT)
        is_mobile = self.hw.get("device_class") == "mobile-android"
        self.sidecar = TlsSidecarSupervisor(port=TLS_SIDECAR_PORT, enabled=bool(ENABLE_TLS_SIDECAR and not is_mobile))
        self.monitor_llm = LocalMonitorLLM(self.db, NODE_ID)
        self.vector_trainer = LocalVectorTrainer(self.db, VECTOR_DIR, TRAIN_DIR)

        self.shutting_down = asyncio.Event()
        self.worker_stop_event = asyncio.Event()
        self.worker_lock = asyncio.Lock()
        self.current_job: Optional[Dict[str, Any]] = None
        self.current_checkpoint: Dict[str, Any] = {}
        self.leads_timestamps: List[float] = []
        self.bg_tasks: List[asyncio.Task] = []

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
        label = ""
        if self.current_job:
            label = f"{self.current_job['country']} · {self.current_job['zone']} · {self.current_job['category']}"
        return {
            "node_id": NODE_ID,
            "node_url": NODE_URL,
            "status": status,
            "current_job_id": self.current_job["id"] if self.current_job else None,
            "current_label": label,
            "checkpoint": self.current_checkpoint,
            "leads_per_min": self.current_leads_per_min(),
            "uptime_sec": round(time.time() - self.election.started_at, 1),
            "sidecar_healthy": self.sidecar.healthy,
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
                    for p in res.json().get("peers") or []:
                        if p.get("node_url") and int(p.get("node_id") or 0) != NODE_ID:
                            rt.election.register_peer_url(p["node_url"])
                except Exception:
                    pass


async def gossip_loop(rt: ClusterRuntime) -> None:
    while not rt.shutting_down.is_set():
        rt.hw = get_hardware_telemetry(MACHINE_ROLE, UPS_MIN_BATTERY_PCT)
        rt.db.upsert_peer(
            NODE_ID,
            NODE_URL,
            rt.hw.get("mac_addr", ""),
            rt.hw.get("device_class", "desktop-pc"),
            rt.hw.get("gpu_name", ""),
            rt.hw.get("gpu_vendor", "cpu"),
            rt.hw.get("capabilities", []),
        )
        if rt.hw.get("should_emergency_drain") and rt.current_job:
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
    while not rt.shutting_down.is_set():
        try:
            if rt.election.am_i_coordinator():
                running = rt.db.get_running_jobs()
                dead_ids = rt.election.get_dead_worker_node_ids(running)
                if dead_ids:
                    unlocked = rt.db.unlock_stale_jobs(dead_ids)
                    if unlocked:
                        await rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), unlocked, [])

                if not rt.db.is_cluster_paused():
                    running_after = rt.db.get_running_jobs()
                    idle_nodes = rt.election.get_idle_healthy_nodes(running_after)
                    if idle_nodes:
                        pending = rt.db.pick_next_pending_jobs(limit=len(idle_nodes))
                        for node_info, job in zip(idle_nodes, pending):
                            target_nid = int(node_info["node_id"])
                            assigned = rt.db.assign_job_to_node(job["id"], target_nid)
                            if not assigned:
                                continue
                            if target_nid != NODE_ID:
                                target_url = str(node_info.get("node_url") or "").rstrip("/")
                                if target_url:
                                    try:
                                        async with httpx.AsyncClient(timeout=4.0) as client:
                                            await client.post(
                                                f"{target_url}/api/p2p/assign",
                                                json={"coordinator_id": NODE_ID, "job": assigned},
                                                headers={"X-API-Key": API_KEY},
                                            )
                                    except Exception:
                                        pass
                            await rt.sync.push_delta_to_peers(rt.election.get_online_peer_urls(), [assigned], [])
        except Exception:
            pass

        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=GOSSIP_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def worker_loop(rt: ClusterRuntime) -> None:
    while not rt.shutting_down.is_set():
        try:
            if rt.db.is_cluster_paused() or rt.hw.get("should_emergency_drain"):
                await asyncio.sleep(1.5)
                continue

            job = rt.db.get_my_assigned_job(NODE_ID)
            if not job:
                await asyncio.sleep(1.0)
                continue

            async with rt.worker_lock:
                rt.worker_stop_event.clear()
                rt.current_job = job
                try:
                    ckpt = json.loads(job.get("checkpoint_json") or "{}")
                except Exception:
                    ckpt = {}
                rt.current_checkpoint = ckpt

                async def save_checkpoint_fn(
                    leads_batch: List[Dict[str, Any]],
                    next_ckpt: Dict[str, Any],
                    mark_status: Optional[str] = None,
                ) -> None:
                    rt.current_checkpoint = next_ckpt
                    added, updated_job, inserted_rows = rt.db.flush_batch_and_checkpoint(
                        job["id"], NODE_ID, leads_batch, next_ckpt, mark_status=mark_status
                    )
                    now_t = time.time()
                    if added > 0:
                        rt.leads_timestamps.extend([now_t] * added)
                    if updated_job:
                        rt.current_job = updated_job
                    peers = rt.election.get_online_peer_urls()
                    if updated_job or inserted_rows:
                        asyncio.create_task(
                            rt.sync.push_delta_to_peers(peers, [updated_job] if updated_job else [], inserted_rows)
                        )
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
                    )
                except Exception as exc:
                    rt.db.flush_batch_and_checkpoint(
                        job["id"], NODE_ID, [], rt.current_checkpoint, mark_status="failed", last_error=str(exc)
                    )
                finally:
                    rt.current_job = None
                    rt.current_checkpoint = {}
        except Exception:
            await asyncio.sleep(2.0)


async def llm_monitor_and_vector_loop(rt: ClusterRuntime) -> None:
    """Runs small-LLM Monitor Supervisor + incremental cool Vector DB indexer."""
    await asyncio.sleep(2.0)
    while not rt.shutting_down.is_set():
        try:
            if rt.election.am_i_coordinator():
                nodes = rt.election.get_all_nodes_snapshot(rt.db.list_peers())
                summary = rt.db.get_summary()
                await rt.monitor_llm.evaluate_cluster(nodes, summary, rt.hw)

            if rt.hw.get("can_vector_host") or NODE_ID == 1:
                if not rt.hw.get("thermal_throttled"):
                    await rt.vector_trainer.index_pending_leads_and_train(limit=100)
        except Exception:
            pass

        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=MONITOR_INTERVAL_SEC)
        except asyncio.TimeoutError:
            pass


async def periodic_maintenance_loop(rt: ClusterRuntime) -> None:
    ticks = 0
    while not rt.shutting_down.is_set():
        ticks += 1
        try:
            if ticks % 6 == 0:
                await rt.sync.pull_catchup_from_peers(rt.election.get_online_peer_urls())
            if ticks % 60 == 0:
                rt.db.wal_checkpoint("PASSIVE")
        except Exception:
            pass
        try:
            await asyncio.wait_for(rt.shutting_down.wait(), timeout=5.0)
        except asyncio.TimeoutError:
            pass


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

    if os.getenv("AUTO_SEED_ON_BOOT", "0") == "1" and NODE_ID == 1 and rt.db.get_summary()["jobs"]["total"] == 0:
        seed_cluster_jobs(rt.db, countries=["IN", "US", "GB", "AU", "AE"], max_zones_per_country=25, max_categories=5)

    await _register_with_seed_peers(rt)
    await rt.sync.pull_catchup_from_peers(rt.election.get_online_peer_urls())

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
        asyncio.create_task(gossip_loop(rt)),
        asyncio.create_task(coordinator_loop(rt)),
        asyncio.create_task(worker_loop(rt)),
        asyncio.create_task(llm_monitor_and_vector_loop(rt)),
        asyncio.create_task(periodic_maintenance_loop(rt)),
    ]
    if rt.sidecar.enabled and os.getenv("SCRAPER_BRIDGE_MODE", "real") != "mock":
        rt.bg_tasks.append(asyncio.create_task(rt.sidecar.supervise_loop(rt.shutting_down)))

    try:
        yield
    finally:
        rt.shutting_down.set()
        rt.worker_stop_event.set()
        rt.sidecar.stop()
        for task in rt.bg_tasks:
            task.cancel()
        await asyncio.gather(*rt.bg_tasks, return_exceptions=True)
        rt.db.close()


app = FastAPI(title="Scraper Multi-PC + Mobile Dual-LLM P2P Cluster", lifespan=lifespan)


def require_rt() -> ClusterRuntime:
    if runtime is None:
        raise HTTPException(status_code=503, detail="Cluster node starting")
    return runtime


@app.get("/", response_class=HTMLResponse)
async def dashboard_home() -> HTMLResponse:
    return HTMLResponse((BASE_DIR / "static" / "index.html").read_text(encoding="utf-8"))


@app.get("/api/health")
async def health_check() -> Dict[str, Any]:
    rt = require_rt()
    return {
        "ok": True,
        "node_id": NODE_ID,
        "coordinator_id": rt.election.get_active_coordinator_id(),
        "sidecar_healthy": rt.sidecar.healthy,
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
        "nodes": rt.election.get_all_nodes_snapshot(rt.db.list_peers()),
        "summary": rt.db.get_summary(),
        "engine_matrix": rt.db.get_engine_matrix(),
        "llm_monitor": rt.monitor_llm.last_status,
        "llm_events": rt.db.get_recent_llm_events(limit=8),
        "vector_trainer": rt.vector_trainer.get_stats(),
        "sync": rt.sync.stats,
    }


@app.post("/api/p2p/join")
async def join_cluster(body: JoinBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    assigned_id = int(body.node_id) if body.node_id and int(body.node_id) > 0 else rt.db.next_available_node_id()
    rt.election.register_peer_url(body.node_url)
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
    return {
        "ok": True,
        "assigned_node_id": assigned_id,
        "coordinator_id": rt.election.get_active_coordinator_id(),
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


@app.post("/api/p2p/heartbeat")
async def receive_heartbeat(body: HeartbeatBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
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
    return {"ok": True, "ack_from": NODE_ID, "coordinator_id": rt.election.get_active_coordinator_id()}


@app.post("/api/p2p/assign")
async def receive_assignment(body: AssignBody, x_api_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    verify_api_key(x_api_key)
    rt = require_rt()
    saved = rt.db.force_accept_assignment(body.job, NODE_ID)
    return {"ok": True, "node_id": NODE_ID, "job_id": saved.get("id")}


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
    idx_res = await rt.vector_trainer.index_pending_leads_and_train(limit=500)
    mon_res = await rt.monitor_llm.evaluate_cluster(
        rt.election.get_all_nodes_snapshot(rt.db.list_peers()), rt.db.get_summary(), rt.hw
    )
    return {"ok": True, "vector_trainer": idx_res, "monitor": mon_res}


@app.get("/api/leads/export.csv")
async def export_csv(country: str = Query(default="")) -> PlainTextResponse:
    rt = require_rt()
    csv_text = rt.db.export_leads_csv(country=country)
    fname = f"scraper_cluster_{country.upper() or 'ALL'}_leads.csv"
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("node:app", host=HOST, port=PORT, log_level="info")
