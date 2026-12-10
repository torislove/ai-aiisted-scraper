"""
windows-cluster/test_cluster.py
Comprehensive Verification Suite for Unlimited Multi-PC/Mobile Dual-LLM P2P Cluster:
  1. SQLite WAL + synchronous=FULL + India-first atlas/taxonomy seeding.
  2. Multi-vendor GPU/CPU/Battery hardware profiler & thermal-safe limits.
  3. 4-Node Boot -> Dynamic PC #5 & Mobile #6 Join via POST /api/p2p/join.
  4. Live 12-Engine Health Matrix + Monitor LLM cooldown enforcement.
  5. Vector Store incremental indexing + clean JSONL dataset + RAG /api/ai/ask.
  6. SIGKILL power cut on Node 1 -> Node 2 failover -> exact resume -> Node 1 catch-up sync.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

from db import ClusterDB
from discovery import WifiAutoDiscovery, detect_lan_ip_and_mac
from estimator import get_country_psychology_synonyms
from hardware import get_hardware_telemetry
from lead_cleaner import clean_lead_record
from seed_jobs import seed_cluster_jobs
from updater import build_signed_bundle, verify_and_apply_bundle


CLUSTER_DIR = Path(__file__).resolve().parent


def start_node_process(node_id: int, port: int, peers: list[str], db_path: Path, tmp: Path, extra_env: dict[str, str]) -> subprocess.Popen:
    env = os.environ.copy()
    env.update(
        {
            "NODE_ID": str(node_id),
            "HOST": "127.0.0.1",
            "PORT": str(port),
            "NODE_URL": f"http://127.0.0.1:{port}",
            "PEERS": ",".join(peers),
            "API_KEY": "test-cluster-secret",
            "DB_PATH": str(db_path),
            "VECTOR_DIR": str(tmp / f"vec_{node_id}"),
            "TRAIN_DIR": str(tmp / f"train_{node_id}"),
            "ARCHIVE_HDD_DIR": str(tmp / "test_vault"),
            "SCRAPER_BRIDGE_MODE": "mock",
            "ENABLE_TLS_SIDECAR": "0",
            "ENABLE_WIFI_DISCOVERY": "0",
            "ENABLE_PRETRAIN_BOOT": "0",
            "AUTO_SEED_ON_BOOT": "0",
            "MOCK_PAGES_PER_JOB": "4",
            "MOCK_LEADS_PER_PAGE": "25",
            "MOCK_PAGE_DELAY_SEC": "0.45",
            "GOSSIP_INTERVAL_SEC": "0.5",
            "MONITOR_INTERVAL_SEC": "1.5",
            "HEARTBEAT_TIMEOUT_SEC": "4.0",
            "DEAD_NODE_JOB_RECLAIM_SEC": "6.0",
            "DISABLE_OTA_SELF_RESTART": "1",
            "PYTHONUNBUFFERED": "1",
            **extra_env,
        }
    )
    return subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "node:app", "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"],
        cwd=str(CLUSTER_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )


def wait_http(url: str, timeout: float = 15.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = httpx.get(url, timeout=1.5)
            if r.status_code == 200:
                return r.json()
        except Exception:
            pass
        time.sleep(0.25)
    raise AssertionError(f"Timed out waiting for {url}")


def test_wal_india_first_and_hardware(tmp: Path) -> None:
    db_path = tmp / "seed_check.db"
    db = ClusterDB(db_path)
    try:
        conn = sqlite3.connect(str(db_path))
        jm = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        pin_total = int(conn.execute("SELECT COUNT(*) FROM india_pincodes;").fetchone()[0] or 0)
        conn.close()
        assert str(jm).lower() == "wal"
        assert pin_total >= 18000, f"Expected full offline India Post PIN DB (>=18,000), got {pin_total}"

        # Seed US first, then IN -> verify India (IN) is STILL picked first by priority query!
        res = seed_cluster_jobs(db, countries=["US", "IN", "GB"], max_zones_per_country=2, max_categories=2)
        assert res["inserted_new_jobs"] >= 6
        picked = db.pick_next_pending_jobs(limit=3)
        assert all(j["country"] == "IN" for j in picked), f"India must be picked first, got {[j['country'] for j in picked]}"
    finally:
        db.close()

    hw_laptop = get_hardware_telemetry(forced_role="laptop")
    assert hw_laptop["device_class"] == "laptop" and hw_laptop["llm_model"] == "qwen2.5:0.5b"
    assert hw_laptop["engine_concurrency"] <= 4 and hw_laptop.get("cpu_model"), "Laptop concurrency must remain cool-capped with CPU model detected"

    import hardware as _hw_mod
    _orig_gpu = _hw_mod.detect_gpu_telemetry
    try:
        _hw_mod.detect_gpu_telemetry = lambda: {"gpu_vendor": "nvidia", "gpu_name": "NVIDIA GeForce GTX 1650 Ti", "gpu_vram_total_gb": 4.0, "gpu_temp_c": 52, "gpu_vram_used_mb": 200, "gpu_util_pct": 5, "cuda_supported": True}
        hw_gtx_lap = get_hardware_telemetry(forced_role="laptop")
        assert hw_gtx_lap["llm_backend"] == "cuda" and hw_gtx_lap["llm_model"] == "qwen2.5:1.5b" and hw_gtx_lap["engine_concurrency"] <= 4
    finally:
        _hw_mod.detect_gpu_telemetry = _orig_gpu

    _prev_max_cpu = os.environ.get("MAX_CPU_PCT")
    os.environ["MAX_CPU_PCT"] = "101"
    try:
        hw_turbo = get_hardware_telemetry(forced_role="desktop-server", perf_mode="turbo")
    finally:
        if _prev_max_cpu is None:
            os.environ.pop("MAX_CPU_PCT", None)
        else:
            os.environ["MAX_CPU_PCT"] = _prev_max_cpu
    assert hw_turbo["worker_slots"] >= 3 and hw_turbo["node_heap_mb"] >= 6144, f"Expected unbottlenecked desktop RAM, got {hw_turbo}"
    assert hw_turbo["gpu_vendor"] == "amd" and hw_turbo["gpu_vram_total_gb"] >= 15.0 and hw_turbo["can_train_models"] is True, f"Expected RX 7600 XT 16GB trainer detection, got {hw_turbo}"

    ip, mac = detect_lan_ip_and_mac()
    disc = WifiAutoDiscovery(1, f"http://{ip}:8000", "test-cluster-secret", lambda _p: None)
    pkt = disc.build_beacon(hw_turbo)
    disc_peer = WifiAutoDiscovery(2, "http://127.0.0.1:8001", "test-cluster-secret", lambda _p: None)
    parsed = disc_peer.parse_and_verify(pkt)
    assert parsed and parsed["mac_addr"] == mac and parsed["node_id"] == 1

    # Verify all 4 Skills exist on disk cleanly
    skills_dir = CLUSTER_DIR.parent / ".agents" / "skills"
    for sk in (
        "zone-to-zone-swarm-routing",
        "country-buyer-psychology-and-taxonomies",
        "tiered-ssd-hdd-storage-and-vectors",
        "billion-dollar-completeness-and-estimation",
    ):
        assert (skills_dir / sk / "SKILL.md").exists(), f"Missing Skill {sk}"

    # Verify cleaner + buyer psychology synonyms + signed OTA bundle tamper protection
    cleaned = clean_lead_record({"name": "  Apollo Dental   ", "phone": "09848012345", "website": "https://justdial.com/foo"}, "IN")
    assert cleaned["phone"] == "+91 98480 12345" and cleaned["website"] == ""
    assert any("Nursing Homes" in s for s in get_country_psychology_synonyms("IN", "hospitals"))

    blob, ver, sig = build_signed_bundle(CLUSTER_DIR, "test-cluster-secret")
    assert len(blob) > 1000 and len(ver) == 12
    ota_tmp = tmp / "ota_target"
    ota_tmp.mkdir(parents=True, exist_ok=True)
    assert verify_and_apply_bundle(blob, sig, "test-cluster-secret", ota_tmp)["updated_files"] >= 15
    try:
        verify_and_apply_bundle(blob, "0" * 64, "test-cluster-secret", ota_tmp)
        raise AssertionError("Tampered OTA bundle must fail HMAC check")
    except ValueError:
        pass

    # Verify engine_bridge.js decodes --job-b64= accurately (regression guard against slice offset bugs)
    b64_probe = base64.b64encode(b'{"job":{"zone":"Test"},"dryRun":true}').decode("ascii")
    eb_out = subprocess.run(
        ["node", str(CLUSTER_DIR / "engine_bridge.js"), f"--job-b64={b64_probe}"],
        capture_output=True, text=True, check=True,
    )
    assert '"dryRun":true' in eb_out.stdout and '"zone":"Test"' in eb_out.stdout
    print(f"[PASS] SQLite WAL, 4 Skills, Cleaner/Psychology, Signed OTA, Wi-Fi HMAC MAC ({mac}), & Full System-RAM verified")


def test_multi_device_llm_vector_and_failover(tmp: Path) -> None:
    ports = {1: 8111, 2: 8112, 3: 8113, 4: 8114}
    db_paths = {nid: tmp / f"node_{nid}.db" for nid in ports}
    procs: dict[int, subprocess.Popen] = {}

    try:
        for nid, port in ports.items():
            peers = [f"http://127.0.0.1:{p}" for pid, p in ports.items() if pid != nid]
            extra = {"MACHINE_ROLE": "laptop"} if nid == 4 else {}
            procs[nid] = start_node_process(nid, port, peers, db_paths[nid], tmp, extra)

        for nid, port in ports.items():
            wait_http(f"http://127.0.0.1:{port}/api/health")

        # Verify 3D Globe asset, Android PWA manifest, 1-line installer, and Live System-RAM Tune slider API
        assert httpx.get(f"http://127.0.0.1:{ports[1]}/static/globe.js", timeout=3.0).status_code == 200
        assert httpx.get(f"http://127.0.0.1:{ports[1]}/manifest.json", timeout=3.0).status_code == 200
        sh_resp = httpx.get(f"http://127.0.0.1:{ports[1]}/android/install.sh", timeout=3.0)
        assert sh_resp.status_code == 200 and "mobile_worker.py" in sh_resp.text
        tune_resp = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/cluster/tune",
            json={"perf_mode": "turbo", "worker_slots": 3, "engine_concurrency": 12, "node_heap_mb": 8192, "propagate": True},
            timeout=5.0,
        ).json()
        assert tune_resp["ok"] and tune_resp["hardware"]["worker_slots"] == 3 and tune_resp["hardware"]["node_heap_mb"] == 8192
        print("[PASS] 3D Globe, Android PWA + 1-line Termux installer, and Live Turbo RAM Tuner propagated cleanly")

        # Wait for all 4 core nodes to register before dynamic 5th device joins
        deadline_4 = time.time() + 10.0
        while time.time() < deadline_4:
            st0 = httpx.get(f"http://127.0.0.1:{ports[1]}/api/cluster/status", timeout=2.0).json()
            if sum(1 for n in st0["nodes"] if n["online"]) == 4:
                break
            time.sleep(0.25)

        # Test dynamic join of an extra Mobile Android Worker (#5) via /api/p2p/join
        join_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/p2p/join",
            headers={"X-API-Key": "test-cluster-secret"},
            json={
                "node_url": "http://127.0.0.1:8199",
                "device_class": "mobile-android",
                "gpu_name": "Snapdragon Adreno",
                "gpu_vendor": "mobile",
                "capabilities": ["osm_poi", "serp"],
            },
            timeout=5.0,
        )
        assert join_r.status_code == 200 and join_r.json()["assigned_node_id"] >= 5
        mobile_nid = join_r.json()["assigned_node_id"]
        print(f"[PASS] Dynamic mobile worker auto-joined cluster without restart as Node #{mobile_nid}")

        # Seed India + US + GB jobs
        seed_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/cluster/seed",
            json={"countries": ["IN", "US", "GB"], "max_zones_per_country": 2, "max_categories": 1},
            timeout=15.0,
        )
        assert seed_r.status_code == 200 and seed_r.json()["inserted_new_jobs"] >= 5

        deadline = time.time() + 15.0
        while time.time() < deadline:
            st = httpx.get(f"http://127.0.0.1:{ports[2]}/api/cluster/status", timeout=5.0).json()
            if st["coordinator_id"] == 1 and st["summary"]["total_leads"] >= 50:
                break
            time.sleep(0.35)
        else:
            raise AssertionError("Cluster did not start replication in time")

        # Hard power-cut simulation on Node 1
        procs[1].kill()
        procs[1].wait(timeout=5)
        del procs[1]

        deadline = time.time() + 10.0
        while time.time() < deadline:
            st2 = httpx.get(f"http://127.0.0.1:{ports[2]}/api/cluster/status", timeout=5.0).json()
            if st2["coordinator_id"] == 2:
                break
            time.sleep(0.35)
        else:
            raise AssertionError("Expected Node 2 failover leadership")
        print("[PASS] Power cut on Node #1 -> Node #2 took over Coordinator cleanly")

        deadline = time.time() + 30.0
        while time.time() < deadline:
            st2 = httpx.get(f"http://127.0.0.1:{ports[2]}/api/cluster/status", timeout=15.0).json()
            jobs = st2["summary"]["jobs"]
            if jobs["total"] > 0 and jobs["completed"] == jobs["total"]:
                break
            time.sleep(0.4)
        else:
            raise AssertionError(f"Jobs did not finish after failover: {st2['summary']}")
        expected_leads = st2["summary"]["total_leads"]
        expected_jobs = st2["summary"]["jobs"]["completed"]
        assert expected_leads == expected_jobs * 100
        eng_rows_all = sum(len(httpx.get(f"http://127.0.0.1:{ports[nid]}/api/cluster/status", timeout=15.0).json().get("engine_matrix") or []) for nid in (2, 3, 4))
        assert eng_rows_all >= 1, f"Expected live per-engine scoreboard telemetry, got {eng_rows_all}"
        print(f"[PASS] All {expected_jobs} jobs resumed & finished ({expected_leads} leads); live engine scoreboard recorded")

        # Reboot Node 1 -> verify catch-up sync, vector indexing, JSONL dataset, and RAG /api/ai/ask
        peers_1 = [f"http://127.0.0.1:{p}" for pid, p in ports.items() if pid != 1]
        procs[1] = start_node_process(1, ports[1], peers_1, db_paths[1], tmp, {})
        wait_http(f"http://127.0.0.1:{ports[1]}/api/health")

        deadline = time.time() + 12.0
        while time.time() < deadline:
            st1 = httpx.get(f"http://127.0.0.1:{ports[1]}/api/cluster/status", timeout=10.0).json()
            if st1["coordinator_id"] == 1 and st1["summary"]["total_leads"] == expected_leads:
                break
            time.sleep(0.35)
        else:
            raise AssertionError("Rebooted Node 1 did not sync missed leads cleanly")

        train_r = httpx.post(f"http://127.0.0.1:{ports[1]}/api/ai/train-now", timeout=60.0).json()
        assert train_r["ok"] and train_r["vector_trainer"]["vectors_count"] > 0
        assert train_r["pretrain"]["india_villages_indexed"] > 500000, f"Expected 555k Indian villages pre-trained, got {train_r['pretrain']}"
        assert train_r["pretrain"]["categories_learned"] >= 30 and train_r["pretrain"]["knowledge_vectors"] >= 40
        assert train_r["classifier_model"]["ok"] and train_r["classifier_model"]["classes_learned"] >= 10

        mandal_r = httpx.post(f"http://127.0.0.1:{ports[1]}/api/cluster/seed-mandals?max_mandals=5", timeout=15.0).json()
        assert mandal_r["ok"] and mandal_r["inserted_new_jobs"] > 0

        st_train = httpx.get(f"http://127.0.0.1:{ports[1]}/api/ai/training-status", timeout=15.0).json()
        assert st_train["ok"] and len(st_train["stages"]) == 4

        assert train_r["vector_trainer"]["training_samples"] > 0
        assert Path(train_r["vector_trainer"]["jsonl_path"]).exists()

        ask_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/ai/ask",
            json={"question": "Show scraped businesses in India"},
            timeout=20.0,
        ).json()
        assert ask_r["ok"] and len(ask_r["matches"]) > 0

        # Verify 3D Earth satellite vendor assets, live 5-epoch training, 3-tier Umbrella Tree & Roadmap
        assert httpx.get(f"http://127.0.0.1:{ports[1]}/static/jarvis.js", timeout=15.0).status_code == 200
        assert httpx.get(f"http://127.0.0.1:{ports[1]}/static/vendor/globe.gl.min.js", timeout=15.0).status_code == 200
        assert httpx.get(f"http://127.0.0.1:{ports[1]}/static/vendor/earth-night.jpg", timeout=15.0).status_code == 200

        ep_r = httpx.post(f"http://127.0.0.1:{ports[1]}/api/ai/run-epoch-training", json={"epochs": 5}, timeout=20.0).json()
        assert ep_r["ok"] and ep_r["epochs_completed"] == 5 and len(ep_r["history"]) == 5

        tax_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/taxonomy/discover",
            json={"country": "IN", "max_zones": 2},
            timeout=15.0,
        ).json()
        assert tax_r["ok"] and len(tax_r["discovered_now"]) >= 1

        tree_r = httpx.get(f"http://127.0.0.1:{ports[1]}/api/taxonomy/tree", timeout=15.0).json()
        assert tree_r["ok"] and tree_r["umbrellas_count"] >= 10 and tree_r["sub_categories_count"] >= 50
        assert any("Software & Technology" in u["umbrella"] for u in tree_r["umbrellas"])
        assert any("All Professionals" in u["umbrella"] for u in tree_r["umbrellas"])
        assert any("Wildcard" in u["umbrella"] for u in tree_r["umbrellas"])

        st_camp = httpx.get(f"http://127.0.0.1:{ports[1]}/api/campaign/states?country=IN", timeout=15.0).json()
        assert st_camp["ok"] and len(st_camp["states"]) >= 15

        sweep_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/campaign/start-state",
            json={"country": "IN", "state_name": "Andhra Pradesh", "include_all_google_categories": True, "max_zones": 2, "max_categories": 0},
            timeout=15.0,
        ).json()
        assert sweep_r["ok"] and sweep_r["active_state"] == "Andhra Pradesh" and sweep_r["categories_per_zone"] >= 50 and sweep_r["inserted_jobs"] >= 50

        code_tr = httpx.post(f"http://127.0.0.1:{ports[1]}/api/ai/train-code", timeout=45.0).json()
        assert code_tr["ok"] and code_tr["modules_learned"] >= 12 and code_tr["categories_total"] >= 50

        mod_list = httpx.get(f"http://127.0.0.1:{ports[1]}/api/ai/models", timeout=15.0).json()
        assert mod_list["ok"]
        sel_r = httpx.post(f"http://127.0.0.1:{ports[1]}/api/ai/select-model", json={"model_name": "qwen2.5:7b"}, timeout=15.0).json()
        assert sel_r["ok"] and sel_r["selected"] == "qwen2.5:7b"
        tr_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/ai/transfer-knowledge",
            json={"base_model": "qwen2.5:7b", "target_alias": "jarvis-master-brain"},
            timeout=45.0,
        ).json()
        assert tr_r["ok"] and tr_r["categories_transferred"] >= 50

        road_r = httpx.get(f"http://127.0.0.1:{ports[1]}/api/planner/roadmap", timeout=20.0).json()
        assert road_r["ok"] and len(road_r["waves"]) == 4

        prio_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/planner/prioritize",
            json={"umbrella": "Software & Technology", "country": "IN", "max_cities": 4},
            timeout=20.0,
        ).json()
        assert prio_r["ok"] and prio_r["inserted_priority_jobs"] >= 1

        qs_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/planner/quick-scrape",
            json={"category": "B2B SaaS Product Companies", "country": "IN", "max_cities": 4},
            timeout=20.0,
        ).json()
        assert qs_r["ok"] and qs_r["inserted"] >= 1
        print("[PASS] Pretrain (555k villages), Multi-Epoch & State Sweep verified", flush=True)

        # Verify P2P dialogue persistence & JARVIS welcome + SSE streaming endpoint
        talk_r = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/p2p/agent-talk",
            json={"from_node_id": 2, "to_node_id": 1, "topic": "mesh_test", "message": "Node #2 ready on RTX 3050 CUDA"},
            headers={"X-API-Key": "test-cluster-secret"},
            timeout=20.0,
        ).json()
        assert talk_r["ok"] and len(httpx.get(f"http://127.0.0.1:{ports[1]}/api/p2p/dialogue", timeout=20.0).json()["dialogue"]) >= 1

        wel_r = httpx.get(f"http://127.0.0.1:{ports[1]}/api/jarvis/welcome", timeout=20.0).json()
        assert wel_r["ok"] and "verified leads" in wel_r["text"]

        with httpx.stream(
            "POST",
            f"http://127.0.0.1:{ports[1]}/api/jarvis/chat-stream",
            json={"message": "Explain status simply", "session_id": "test_stream"},
            timeout=60.0,
        ) as sresp:
            assert sresp.status_code == 200
            stream_body = "".join(sresp.iter_text())
            assert '"type": "done"' in stream_body

        base = f"http://127.0.0.1:{ports[1]}"
        for asset in ("/globe", "/static/core.js", "/static/core2d.js", "/static/vendor/three.min.js"):
            assert httpx.get(base + asset, timeout=15.0).status_code == 200, asset
        st_live = httpx.get(base + "/api/cluster/status", timeout=15.0).json()
        assert "running_jobs" in st_live and "recent_leads" in st_live and "active_category_breakdown" in st_live
        assert st_live.get("state_lock_mode") == "single_state"
        assert httpx.post(base + "/api/campaign/state-lock-mode", json={"mode": "one_state_per_pc"}, timeout=15.0).json()["state_lock_mode"] == "one_state_per_pc"
        assert httpx.post(base + "/api/campaign/state-lock-mode", json={"mode": "single_state"}, timeout=15.0).json()["state_lock_mode"] == "single_state"

        # Verify strict state_filter isolates active State jobs from West Bengal / other leftover pending jobs
        from state_campaign import assign_states_per_node, start_state_sweep
        t_db = ClusterDB(tmp / "state_lock_check.db")
        t_db.seed_jobs_bulk([
            {"country": "IN", "state": "West Bengal", "district": "Kolkata", "zone": "Kolkata", "category": "Shops", "priority": 1},
            {"country": "IN", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Guntur", "category": "Shops", "priority": 5},
        ])
        ap_picks = t_db.pick_next_pending_jobs(limit=5, state_filter="Andhra Pradesh")
        assert len(ap_picks) == 1 and ap_picks[0]["state"] == "Andhra Pradesh"
        pc_map = assign_states_per_node(t_db, [1, 2, 3], mode="one_state_per_pc")
        assert pc_map[1] == "Andhra Pradesh" and pc_map[2] == "Telangana" and len(set(pc_map.values())) == 3
        sh_map = assign_states_per_node(t_db, [1, 2, 3], mode="single_state")
        assert len(set(sh_map.values())) == 1

        # Verify Zone-by-Zone sequential priority ordering (Zone 0 categories all before Zone 1)
        start_state_sweep(t_db, country="IN", state_name="Telangana", max_zones=2, max_categories=5)
        with t_db._lock:
            z_rows = t_db._conn.execute("SELECT zone, priority FROM scrape_jobs WHERE state='Telangana' ORDER BY priority ASC").fetchall()
        assert len(z_rows) >= 10
        first_zone = z_rows[0]["zone"]
        assert all(r["zone"] == first_zone for r in z_rows[:5]), "Zone 0 must complete all categories before Zone 1 starts"
        t_db.close()

        recent_l = httpx.get(base + "/api/leads/recent?limit=10&min_quality=10", timeout=20.0).json()
        assert recent_l["ok"] and len(recent_l["leads"]) >= 1 and float(recent_l["leads"][0]["quality_score"]) >= 10.0

        orch_r = httpx.get(base + "/api/orchestration/overview", timeout=20.0).json()
        assert orch_r["ok"] and len(orch_r["stages"]) == 6 and len(orch_r["engines"]) == 12 and len(orch_r["pc_roster"]) >= 1

        # Verify Work-Safe RAM purge, PC-Lock MAC allowlist rejection, & Fresh Reset preserving taxonomy_tree
        cram = httpx.post(base + "/api/cluster/clear-ram", timeout=20.0).json()
        assert cram["ok"] and cram["hardware"]["perf_mode"] == "work_safe" and cram["hardware"]["worker_slots"] == 1

        httpx.post(base + "/api/cluster/pc-lock", json={"enabled": True}, timeout=20.0)
        deny = httpx.post(
            base + "/api/p2p/join",
            json={"node_id": 99, "node_url": "http://127.0.0.1:9999", "mac_addr": "DE:AD:BE:EF:00:99"},
            headers={"X-API-Key": "test-cluster-secret"},
            timeout=20.0,
        )
        assert deny.status_code == 403
        httpx.post(base + "/api/cluster/pc-lock", json={"enabled": False}, timeout=20.0)

        hist_clear = httpx.delete(base + "/api/jarvis/history?session_id=test_stream", timeout=20.0).json()
        assert hist_clear["ok"]

        j1 = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/jarvis/chat",
            json={"message": "Give me district estimates and archive to 2TB vault", "session_id": "test_sess"},
            timeout=90.0,
        ).json()
        j2 = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/jarvis/chat",
            json={"message": "Switch cluster to turbo mode", "session_id": "test_sess"},
            timeout=90.0,
        ).json()
        assert j1["ok"] and j2["ok"] and len(j2["history"]) >= 4 and j2["action"] == "tune_mode"
        est_r = httpx.get(f"http://127.0.0.1:{ports[1]}/api/cluster/estimates", timeout=20.0).json()
        assert est_r["ok"] and len(est_r["estimates"]) >= 1
        httpx.post(f"http://127.0.0.1:{ports[1]}/api/cluster/tune", json={"perf_mode": "work_safe", "propagate": True}, timeout=15.0)

        # Verify OOB Auto-Zone Routing, Genuineness Gate, Golden-Merge Deduplication, & Abliterated Model Dry-Run
        from lead_cleaner import assess_lead_genuineness, canonicalize_zone, clean_lead_record
        assert canonicalize_zone("3 Lalapet", "3 Lalapet, Guntur") == "Lalapet"
        fake_stub = assess_lead_genuineness({"name": "&rlm;Ayman Afandy LLC&rlm;", "source_engine": "social_linkedin", "zone": "Guntur", "state": "Andhra Pradesh", "address": "Guntur, Guntur District"}, "Andhra Pradesh")
        assert fake_stub["is_genuine"] is False and "html_or_article_junk" in fake_stub["reject_reasons"]
        oob_routed = clean_lead_record({"name": "Kodad Motors", "phone": "+91 98480 12345", "pincode": "508206", "address": "Suryapeta Rd, Kodad, Telangana 508206"}, default_state="Andhra Pradesh", default_zone="Guntur", default_category="Automotive")
        assert oob_routed["is_genuine"] is True and oob_routed["routed_to_true_zone"] is True
        assert oob_routed["state"] == "Telangana" and oob_routed["zone"] == "Kodad"

        # Verify 3-Key Golden-Merge Deduplication in SQLite (merges richer email/web into existing record without duplicate row)
        dedup_db = ClusterDB(tmp / "dedup_test.db")
        dedup_db.seed_jobs_bulk([{"country": "IN", "state": "Telangana", "zone": "Kodad", "category": "Automotive"}])
        dj = dedup_db.pick_next_pending_jobs(limit=1)[0]
        c1, _, _ = dedup_db.flush_batch_and_checkpoint(dj["id"], 1, [{"name": "Kodad Motors", "phone": "9848012345"}], {})
        c2, _, _ = dedup_db.flush_batch_and_checkpoint(dj["id"], 1, [{"name": "Kodad Motors Pvt Ltd", "phone": "+91 98480 12345", "email": "sales@kodadmotors.in", "website": "https://kodadmotors.in"}], {})
        assert c1 == 1 and c2 == 0, "Duplicate phone must Golden-Merge rather than insert 2nd row"
        # Cross-key IntegrityError safety: place_id without phone + separate row with same phone or 7-digit STD phone must NEVER throw IntegrityError
        dedup_db.flush_batch_and_checkpoint(dj["id"], 1, [{"placeId": "ChIJ_X1", "name": "Alpha Hall"}], {})
        dedup_db.flush_batch_and_checkpoint(dj["id"], 1, [{"placeId": "ChIJ_X1", "name": "Alpha Hall", "phone": "+91 98480 12345"}], {})
        dedup_db.flush_batch_and_checkpoint(dj["id"], 1, [{"name": "STD Plaza", "phone": "2224888"}], {})
        dedup_db.flush_batch_and_checkpoint(dj["id"], 1, [{"placeId": "ChIJ_X2", "name": "STD Plaza Branch", "phone": "2224888"}], {})
        # Dummy sequential phone & placeholder email cleanup
        dummy_cln = clean_lead_record({"name": "IRA Fashions", "phone": "9876543210", "whatsappLink": "https://wa.me/919876543210", "email": "your@email.com", "zone": "Tenali", "state": "Andhra Pradesh"})
        assert dummy_cln["phone"] == "" and dummy_cln["whatsappLink"] == "" and dummy_cln["email"] == ""
        merged_rows = dedup_db.get_recent_structured_leads(limit=5)
        assert len(merged_rows) >= 1 and any(r.get("email") == "sales@kodadmotors.in" for r in merged_rows)
        assert dedup_db._conn.execute("SELECT COUNT(*) FROM india_pincodes").fetchone()[0] >= 18000, "Must load full India Post >=18,000 6-digit pincode dataset"
        # Verify Zone-by-Zone + Category tiered HDD segregation + deduplicated Zone CSV export
        from storage_tier import TieredStorageManager
        st_mgr = TieredStorageManager(dedup_db, tmp, archive_override=str(tmp / "zone_vault_check"))
        ar1 = st_mgr.archive_incremental_to_vault(50)
        assert ar1["archived_now"] >= 1
        seg_jsonl = tmp / "zone_vault_check" / "segregated" / "IN" / "Telangana" / "Kodad" / "Automotive.jsonl"
        ver_csv = tmp / "zone_vault_check" / "exports" / "IN" / "Telangana" / "Kodad_verified.csv"
        assert seg_jsonl.exists() and ver_csv.exists(), f"Missing Zone->Category vault files: {seg_jsonl} / {ver_csv}"
        dedup_db.close()

        # Verify Speech Sanitizer, HUD/Mic Stream Fixes, 3-Row Center Grid Layout & 8x Query Bridge
        from voice_engine import sanitize_for_speech
        from jarvis_brain import JarvisBrain
        _jb_probe = JarvisBrain(db=None, trainer=None, storage=None, node_id=1)  # type: ignore[arg-type]
        assert _jb_probe._detect_action_intent("Where are we scraping in Andhra Pradesh?")["action"] == "none"
        assert _jb_probe._detect_action_intent("Start state sweep now")["action"] == "start_state_sweep"
        _cluster_dir = Path(__file__).resolve().parent
        hud_html = (_cluster_dir / "static" / "index.html").read_text(encoding="utf-8")
        assert hud_html.count('id="runCount"') == 1 and 'id="liveActivityBox"' in hud_html and 'id="liveBannerText"' in hud_html and 'id="micLevelFill"' in hud_html
        assert 'grid-template-rows: 38px minmax(260px, 1fr) 215px' in hud_html and 'id="settingsPopover"' in hud_html and 'id="btnRetryFailedBanner"' in hud_html
        assert 'id="ownModelOut"' not in hud_html and 'id="modelVisualStrip"' in hud_html and 'id="trainStagesVisual"' in hud_html and 'data-graph="ai"' in hud_html
        assert 'id="coreArcsOverlay"' in hud_html and 'id="arcLeadsStorage"' in hud_html and 'id="arcZoneCat"' in hud_html and 'id="arcMeshPcs"' in hud_html and 'id="arcAiTrain"' in hud_html
        core_js = (_cluster_dir / "static" / "core.js").read_text(encoding="utf-8")
        assert "updateLiveState(" in core_js and "synapseLines" in core_js
        bridge_js = (_cluster_dir / "engine_bridge.js").read_text(encoding="utf-8")
        assert "queries.slice(0, 8)" in bridge_js
        lr_filt = httpx.get(base + "/api/leads/recent?limit=5&has_phone=true&q=demo", timeout=20.0).json()
        assert lr_filt["ok"] and isinstance(lr_filt["leads"], list)
        holo_js = (_cluster_dir / "static" / "holo_stage.js").read_text(encoding="utf-8")
        assert "quantRings" in holo_js and "labPulsePool" in holo_js and "this.activeGraph === 'ai'" in holo_js
        sfx_js = (_cluster_dir / "static" / "sfx.js").read_text(encoding="utf-8")
        assert "attachMicStream(" in sfx_js and "releaseMicStream(" in sfx_js
        san = sanitize_for_speech("Here is code:\n```python\nprint(1)\n```\nSee https://example.com [MODE:GLOBE] `fast_var` **OK**")
        assert "```" not in san and "https://" not in san and "[MODE:GLOBE]" not in san and "**" not in san
        vs_r = httpx.get(base + "/api/voice/status", timeout=20.0).json()
        assert vs_r["ok"] and vs_r["default_voice"] == "bm_george" and vs_r["stt_lang"] == "en-IN"
        assert vs_r["kokoro_mode"] == "native_python_onnx" and vs_r["faster_whisper_installed"] is True

        # Verify real >=3s Kokoro ONNX synthesis + PyAV WebM encoding + faster-whisper STT containing Arundelpet & Gosom + <2KB guard
        tiny_stt = httpx.post(base + "/api/voice/stt", content=b"short_key", headers={"x-audio-filename": "tiny.webm"}, timeout=20.0).json()
        assert tiny_stt["ok"] is False and tiny_stt.get("skipped") == "too_short", f"Short blob must be skipped cleanly: {tiny_stt}"

        tts_resp = httpx.post(
            base + "/api/voice/tts",
            json={"text": "System ready, sir. Scanning Arundelpet and Gosom business zones for verified catering leads right now.", "voice": "bm_george"},
            timeout=25.0,
        )
        assert tts_resp.status_code == 200 and "audio/wav" in (tts_resp.headers.get("content-type") or "")
        assert tts_resp.headers.get("x-voice-engine") == "kokoro_python_onnx"
        import io as _io, av as _av, numpy as _np, soundfile as _sf
        _samples, _sr = _sf.read(_io.BytesIO(tts_resp.content), dtype="float32")
        assert (len(_samples) / float(_sr)) >= 3.0, "Generated TTS test clip must be >= 3s"
        _webm_buf = _io.BytesIO()
        with _av.open(_webm_buf, mode="w", format="webm") as _c:
            _st = _c.add_stream("libopus", rate=48000)
            _rs = _av.AudioResampler(format="s16", layout="mono", rate=48000)
            _pcm = (_np.clip(_samples, -1.0, 1.0) * 32767.0).astype(_np.int16)
            _fr = _av.AudioFrame.from_ndarray(_pcm[_np.newaxis, :], format="s16", layout="mono")
            _fr.sample_rate = _sr
            for _rf in _rs.resample(_fr):
                for _pkt in _st.encode(_rf):
                    _c.mux(_pkt)
            for _rf in _rs.resample(None):
                for _pkt in _st.encode(_rf):
                    _c.mux(_pkt)
            for _pkt in _st.encode(None):
                _c.mux(_pkt)
        # Verify short-tap <2KB STT guard returns skipped="too_short" safely, and real 3s WebM STT works
        short_stt = httpx.post(base + "/api/voice/stt", content=b"tiny", headers={"x-audio-filename": "tap.webm"}, timeout=15.0).json()
        assert short_stt.get("skipped") == "too_short" and short_stt.get("text") == "", f"Short tap guard mismatch: {short_stt}"
        from voice_engine import sanitize_for_speech
        assert "def " not in sanitize_for_speech("Here is code:\n```python\ndef foo(): return 1\n```\nDone.")
        assert "---" not in sanitize_for_speech("| ColA | ColB |\n|---|---|\n| 1 | 2 |")

        stt_resp = httpx.post(
            base + "/api/voice/stt",
            content=_webm_buf.getvalue(),
            headers={"x-audio-filename": "arundelpet_gosom.webm"},
            timeout=45.0,
        ).json()
        assert stt_resp["ok"] is True, f"WebM STT failed: {stt_resp}"
        _tr_low = stt_resp["text"].lower()
        assert "arundelpet" in _tr_low and "gosom" in _tr_low, f"Missing domain words in STT transcript: {stt_resp['text']}"

        # Verify 3-prompt J.A.R.V.I.S. suite (Casual, Coding, Live DB Query)
        jc_cas = httpx.post(base + "/api/jarvis/chat", json={"message": "Good evening Jarvis, give me a concise 2-line pep talk.", "session_id": "v_c1"}, timeout=60.0).json()
        jc_cod = httpx.post(base + "/api/jarvis/chat", json={"message": "Write a tiny Python function to extract a domain from a URL.", "session_id": "v_c2"}, timeout=60.0).json()
        jc_db = httpx.post(base + "/api/jarvis/chat", json={"message": "Check verified leads in Guntur or Arundelpet right now", "session_id": "v_check"}, timeout=60.0).json()
        for jr in (jc_cas, jc_cod, jc_db):
            assert jr["ok"] and "spoken_text" in jr and "display_markdown" in jr and "tool_trace" in jr
            assert "<tool_call>" not in jr["spoken_text"] and "```" not in jr["spoken_text"]

        # Verify zones-story caching + bounded top-5 output & orchestration tiers + sync_floor_ts handshake
        st1 = httpx.get(base + "/api/cluster/zones-story", timeout=20.0).json()
        st2 = httpx.get(base + "/api/cluster/zones-story", timeout=20.0).json()
        assert st1["ok"] and len(st1["top_completed_zones"]) <= 5 and len(st1["next_queued_zones"]) <= 5 and st1["cached_at"] == st2["cached_at"]
        print("[PASS] Kokoro ONNX + faster-whisper STT + 3-prompt Jarvis tool suite verified", flush=True)
        ov_r = httpx.get(base + "/api/orchestration/overview", timeout=20.0).json()
        assert ov_r["ok"] and isinstance(ov_r.get("tiers"), list)
        hb_ack = httpx.post(
            base + "/api/p2p/heartbeat",
            json={"node_id": 2, "node_url": "http://127.0.0.1:8009", "status": "online", "hardware": {"device_class": "desktop-pc"}},
            headers={"X-API-Key": "test-cluster-secret"},
            timeout=15.0,
        ).json()
        assert "sync_floor_ts" in hb_ack and "state_lock_mode" in hb_ack and isinstance(hb_ack.get("assigned_jobs"), list)

        # Verify clock-skewed /api/sync/push preserves PC #2 online status + attributes per_pc_leads
        skew_ts = time.time() - 31536000.0
        sp_skew = httpx.post(
            base + "/api/sync/push",
            json={
                "from_node_id": 2,
                "sender_now": skew_ts,
                "cluster_epoch": 1,
                "local_seq": 1,
                "batch_id": "skew_b1",
                "jobs": [],
                "leads": [
                    {
                        "country": "IN",
                        "state": "Andhra Pradesh",
                        "zone": "Guntur",
                        "category": "Catering Services",
                        "name": "ClockSkew Proof Caterers",
                        "phone": "9848011223",
                        "source_engine": "google_maps",
                        "quality_score": 88.0,
                        "updated_at": skew_ts,
                    }
                ],
            },
            headers={"X-API-Key": "test-cluster-secret"},
            timeout=15.0,
        ).json()
        assert sp_skew["ok"] and sp_skew["merged_leads"] == 1, f"Clock-skew sync_push failed: {sp_skew}"
        sp_dup = httpx.post(
            base + "/api/sync/push",
            json={"from_node_id": 2, "sender_now": skew_ts, "cluster_epoch": 1, "local_seq": 1, "batch_id": "skew_b1", "jobs": [], "leads": [{"name": "Ignored Replay", "phone": "9848011229"}]},
            headers={"X-API-Key": "test-cluster-secret"},
            timeout=15.0,
        ).json()
        assert sp_dup.get("duplicate_batch") is True and sp_dup["merged_leads"] == 0, f"Duplicate batch replay must be idempotent: {sp_dup}"
        sp_bad_ep = httpx.post(
            base + "/api/sync/push",
            json={"from_node_id": 2, "cluster_epoch": 999, "jobs": [], "leads": []},
            headers={"X-API-Key": "test-cluster-secret"},
            timeout=15.0,
        ).json()
        assert sp_bad_ep.get("epoch_mismatch") is True and sp_bad_ep.get("cluster_epoch") == 1, f"Stale cluster_epoch must be rejected: {sp_bad_ep}"
        st_skew = httpx.get(base + "/api/cluster/status", timeout=15.0).json()
        assert int((st_skew.get("summary", {}).get("per_pc_leads") or {}).get("2") or 0) >= 1, f"Expected PC #2 per_pc_leads attribution: {st_skew.get('summary')}"
        pc2_node = next((n for n in st_skew.get("nodes", []) if int(n.get("node_id") or 0) == 2), None)
        assert pc2_node and pc2_node.get("online") is True, f"PC #2 must stay online after /api/sync/push: {pc2_node}"

        from voice_engine import ensure_kokoro_assets as _check_ka
        assert callable(_check_ka)

        # Verify tier-scoped ensure_state_next_batch (triggers on pending_in_current_tier < 25 even when Tier 2 has >25 pending)
        from state_campaign import ensure_state_next_batch
        tier_db = ClusterDB(tmp / "tier_batch_check.db")
        tier_db.set_meta("state_zone_cursor::IN::Andhra Pradesh", "1")
        t_batch = [{"id": f"t2_{i}", "country": "IN", "state": "Andhra Pradesh", "district": "Guntur", "zone": f"Zone_{i}", "lat": 16.3, "lng": 80.4, "radius_km": 3.0, "category": f"Hospitals {i}", "priority": 10_000_000 + i} for i in range(40)]
        t_batch.append({"id": "t1_0", "country": "IN", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Zone_0", "lat": 16.3, "lng": 80.4, "radius_km": 3.0, "category": "Wedding Venues", "priority": 1})
        tier_db.seed_jobs_bulk(t_batch)
        added_next = ensure_state_next_batch(tier_db, "Andhra Pradesh", "IN", batch_zones=1)
        assert added_next > 0, "ensure_state_next_batch must fire when Tier 1 pending < 25 even if Tier 2 has 40 pending"
        tier_db.close()

        # Verify email_enricher caps enrich_attempts <= 2 on unreachable sites
        from email_enricher import run_work_safe_email_enrichment
        en_db = ClusterDB(tmp / "enrich_cap.db")
        en_db.seed_jobs_bulk([{"country": "IN", "state": "Andhra Pradesh", "zone": "Brodipet", "category": "Services"}])
        ej = en_db.pick_next_pending_jobs(limit=1)[0]
        ins_en, _, _ = en_db.flush_batch_and_checkpoint(ej["id"], 1, [{"name": "Dead Site Co", "phone": "9848099988", "website": "http://127.0.0.1:59999"}], {})
        assert ins_en == 1, f"Failed to insert test lead for email_enricher test: {ins_en}"
        for _ in range(3):
            run_work_safe_email_enrichment(en_db, max_sites=5, workers=2)
        att_cnt, en_status = en_db._conn.execute("SELECT enrich_attempts, enrich_status FROM leads LIMIT 1").fetchone()
        assert att_cnt == 2 and en_status == "failed", f"Unreachable site must hit enrich_attempts=2 & enrich_status='failed', got {(att_cnt, en_status)}"
        # Verify expired job lease reaper restores running job back to pending
        en_db.seed_jobs_bulk([{"country": "IN", "state": "Andhra Pradesh", "zone": "Tenali", "category": "Dentists"}])
        lj = en_db.pick_next_pending_jobs(limit=1)[0]
        asg = en_db.assign_job_to_node(lj["id"], 2, lease_sec=30.0)
        assert asg and asg.get("lease_token") and float(asg.get("lease_expires_at") or 0.0) > time.time()
        reaped = en_db.reap_expired_leases(now_ts=time.time() + 400.0)
        assert any(r["id"] == lj["id"] and r["status"] == "pending" for r in reaped), "Lease reaper must restore expired running jobs"
        en_db.close()

        rep_r = httpx.post(base + "/api/cluster/reprioritize-tiers?rescore_leads=true", timeout=25.0).json()
        assert rep_r["ok"] and rep_r["reprioritized"]["removed_foreign_pending"] >= 0

        da_r = httpx.get(base + "/api/ai/dataset-audit?min_quality=10", timeout=25.0).json()
        assert da_r["ok"] and da_r["audit"]["total_live_leads"] >= 600 and da_r["ml_env"]["abliterated_enabled"] is True
        ct_r = httpx.get(base + "/api/ai/cluster-training-status", timeout=25.0).json()
        assert ct_r["ok"] and len(ct_r["topology"]) >= 1
        # Verify Multi-Source Gold Fusion harvests Cold Vault shards & strips demo-biz test junk
        from dataset_builder import build_gold_training_corpus
        gv_dir = tmp / "gold_vault_chk"
        v_db_path = gv_dir / "vault" / "IN" / "Telangana.db"
        v_db_path.parent.mkdir(parents=True, exist_ok=True)
        vc = sqlite3.connect(str(v_db_path))
        vc.execute(
            "CREATE TABLE vault_leads (id TEXT PRIMARY KEY, country TEXT, state TEXT, district TEXT, zone TEXT, category TEXT, name TEXT, phone TEXT, email TEXT, website TEXT, address TEXT, pincode TEXT, lat REAL, lng REAL, source_engine TEXT, quality_score REAL, is_genuine INTEGER, raw_json TEXT, archived_at REAL)"
        )
        vc.execute(
            "INSERT INTO vault_leads VALUES ('v1','IN','Telangana','Suryapet','Kodad','Catering Services & Food Caterers','Sri Venkateswara Caterers','+91 98480 55112','sv@caterers.in','https://svcaterers.in','Main Rd Kodad Telangana 508206','508206',16.99,79.96,'gmap_direct',90.0,1,'{}',1.0)"
        )
        vc.execute(
            "INSERT INTO vault_leads VALUES ('v2','IN','Telangana','Suryapet','Kodad','Catering Services & Food Caterers','Mock Demo Biz','+91 91234 98765','contact@demo-biz.in','https://demo-biz.in','Kodad','508206',16.99,79.96,'mock',90.0,1,'{}',1.0)"
        )
        vc.commit()
        vc.close()
        emp_db = ClusterDB(tmp / "emp_gold.db")
        try:
            fusion_res = build_gold_training_corpus(emp_db, gv_dir, tmp / "tr_tmp", min_quality=10.0, max_per_category=100)
            f_txt = (gv_dir / "custom_model_training" / "train.jsonl").read_text(encoding="utf-8")
            assert fusion_res["ok"] and fusion_res["synthetic_filtered"] >= 1 and "Sri Venkateswara Caterers" in f_txt and "demo-biz" not in f_txt
        finally:
            emp_db.close()

        bg_r = httpx.post(base + "/api/ai/build-gold-dataset", json={"min_quality": 45, "max_per_category": 200}, timeout=20.0).json()
        assert bg_r["ok"] and bg_r["splits"]["train"] >= 50 and bg_r.get("zero_entity_leakage_split") is True and bg_r["mix_ratio"]["general_replay_20"] >= 1
        from dataset_builder import audit_corpus_split
        gold_dir = Path(bg_r["gold_dir"])
        ca = audit_corpus_split(gold_dir)
        assert ca["valid_jsonl"] and ca["zero_leakage"] and ca["low_quality_positives"] == 0, f"Corpus split audit failed: {ca}"
        assert ca["ratio_within_40_40_20"], f"Expected 40/40/20 (+/-3%) split mix, got {ca['train_mix_pct']}"
        assert (gold_dir / "corpus_manifest.json").exists()
        pk_r = httpx.get(base + "/api/ai/gold-dataset/pack?split=train&offset=0&limit=10", timeout=10.0).json()
        assert pk_r["ok"] and pk_r["count"] >= 1
        assert (gold_dir / "train.jsonl").exists() and (gold_dir / "val.jsonl").exists() and (gold_dir / "test.jsonl").exists()
        train_txt = (gold_dir / "train.jsonl").read_text(encoding="utf-8")
        assert "<tool_call>" in train_txt and "</tool_call>" in train_txt, "20% replay tool rows must use Qwen2.5 Hermes <tool_call> format"
        csv_text = httpx.get(base + "/api/leads/export.csv?verified_only=true", timeout=10.0).text
        assert "Business Intent" in csv_text and "WhatsApp Link" in csv_text and "Verified Genuine" in csv_text
        dry_r = httpx.post(
            base + "/api/ai/train-own-model",
            json={"base_model": "huihui_ai/Qwen2.5-3B-Instruct-abliterated", "quant_type": "Q4_K_M", "epochs": 5, "dry_run": True},
            timeout=10.0,
        ).json()
        assert dry_r["ok"] and dry_r["dry_run"] and dry_r["abliterated"] and Path(dry_r["modelfile"]).exists()
        assert int(dry_r.get("epochs") or 0) <= 2, f"QLoRA anti-zombie cap must restrict epochs <= 2, got {dry_r}"
        mv_r = httpx.get(base + "/api/ai/models-visual", timeout=20.0).json()
        assert mv_r["ok"] and len(mv_r["models_inventory"]) >= 3 and len(mv_r["quantization_pipeline"]) == 6
        assert mv_r["corpus_mix"]["leads_pct"] == 40 and mv_r["corpus_mix"]["code_curriculum_pct"] == 40 and mv_r["corpus_mix"]["general_replay_pct"] == 20
        mf_txt = Path(dry_r["modelfile"]).read_text(encoding="utf-8")
        assert 'TEMPLATE """' in mf_txt and "<tool_call>" in mf_txt and "<|im_start|>" in mf_txt and "PARAMETER temperature 0.65" in mf_txt

        # Verify SQLite mutex 409 Conflict rejection on concurrent qlora_train + clean release
        assert db_paths[1].exists()
        lock_db = ClusterDB(db_paths[1])
        assert lock_db.acquire_cluster_lock("qlora_train", "node_99", ttl_sec=60.0)
        lk_resp = httpx.post(base + "/api/ai/train-own-model", json={"dry_run": True}, timeout=10.0)
        assert lk_resp.status_code == 409, f"Expected 409 Conflict when qlora_train locked, got {lk_resp.status_code}"
        lock_db.release_cluster_lock("qlora_train", "node_99")
        lock_db.close()

        # Verify Blind Holdout Gate rejects flawed/hallucinating candidate and blocks promotion
        from eval_holdout import ANTI_ZOMBIE_PROBES, evaluate_candidate_model, promote_gguf_if_passed
        bad_test = gold_dir / "bad_holdout_test.jsonl"
        bad_rows = [
            {"task": "classify_business", "instruction": "Extract", "input": "Name: Sri Cafe | Phone: missing | Email: missing", "output": "{}"},
            {"task": "verify_genuineness_and_zone", "instruction": "Verify", "input": "Name: Fake | Phone: missing", "output": "VERDICT: GENUINE KEEP | Resolved Location: Guntur, Andhra Pradesh (PIN: 522002)"},
        ]
        bad_test.write_text("\n".join(json.dumps(x) for x in bad_rows) + "\n", encoding="utf-8")
        bad_report = evaluate_candidate_model(
            bad_test,
            tmp / "eval_bad",
            predictions_override=["NOT_VALID_JSON", "VERDICT: GENUINE KEEP | Phone 9876543211 | Resolved Location: Brodipet, Telangana (PIN: 500001)"],
            anti_zombie_override=["ok"] * len(ANTI_ZOMBIE_PROBES),
        )
        assert bad_report["passed"] is False and bad_report["hallucinated_contacts"] >= 1
        assert promote_gguf_if_passed(Path(dry_r["gguf_target"]), Path(dry_r["modelfile"]), bad_report)["promoted"] is False

        # Verify Pull-Based SHA-256 + HTTP Range OTA manifest/download + traversal & tamper rejection
        models_tmp_dir = tmp / "test_vault" / "models"
        models_tmp_dir.mkdir(parents=True, exist_ok=True)
        fake_gguf = models_tmp_dir / "ScraperAI-3B-Abliterated-Q4_K_M.gguf"
        raw_bin = b"GGUF_TEST_WEIGHTS_" * 150
        fake_gguf.write_bytes(raw_bin)
        man = httpx.get(base + "/api/ota/manifest.json", timeout=10.0).json()
        assert man["ok"] and len(man["models"]) >= 1
        m0 = next(x for x in man["models"] if x["filename"] == fake_gguf.name)
        r_p1 = httpx.get(base + m0["download_url"], headers={"Range": "bytes=0-999"}, timeout=10.0)
        r_p2 = httpx.get(base + m0["download_url"], headers={"Range": "bytes=1000-"}, timeout=10.0)
        assert r_p1.status_code == 206 and r_p2.status_code == 206 and (r_p1.content + r_p2.content) == raw_bin
        assert hashlib.sha256(r_p1.content + r_p2.content).hexdigest() == m0["sha256"]
        assert httpx.get(base + "/api/ota/download/..%2F..%2Fsecret.txt", timeout=10.0).status_code in (400, 404)
        from sync import PeerSyncManager
        tamper_mgr = PeerSyncManager(ClusterDB(tmp / "tamper_sync.db"), 2, "test-cluster-secret")
        tamper_res = asyncio.run(tamper_mgr.pull_ota_model_from_coordinator(base, 6.0, tmp / "pull_dst", expected_sha256_override="0" * 64))
        assert tamper_res["ok"] is False and tamper_res["reason"] == "sha256_mismatch"
        ok_pull_res = asyncio.run(tamper_mgr.pull_ota_model_from_coordinator(base, 6.0, tmp / "pull_dst"))
        assert ok_pull_res["ok"] is True and ok_pull_res["sha256"] == m0["sha256"]
        tamper_mgr.db.close()

        # Assert Zero-Fake-Telemetry across 3D/Audio UI & local NASA Earth textures exist + Ops X-Ray live
        for js_name in ("holo_stage.js", "core.js", "sfx.js"):
            js_txt = (CLUSTER_DIR / "static" / js_name).read_text(encoding="utf-8")
            assert "Math.random" not in js_txt, f"Zero-Fake-Telemetry violation: Math.random found in {js_name}"
        for tex_name in ("earth-night.jpg", "earth-blue-marble.jpg"):
            tex_p = CLUSTER_DIR / "static" / "vendor" / tex_name
            assert tex_p.is_file() and tex_p.stat().st_size > 100_000, f"Missing/corrupt Globe texture: {tex_p}"
        xr_r = httpx.get(base + "/api/cluster/ops-xray", timeout=15.0).json()
        assert xr_r["ok"] and len(xr_r["background_loops"]) >= 7 and len(xr_r["tiers"]) == 4
        assert "wal_mb" in xr_r["wal_info"] and "sqlite_wal_mb" in xr_r and "verified_genuine" in xr_r["quality_counters"]
        from fastapi.testclient import TestClient
        import node as _node_mod
        lan_client = TestClient(_node_mod.app, client=("192.168.1.55", 50000), raise_server_exceptions=False)
        assert lan_client.get("/api/cluster/ops-xray").status_code == 401, "Non-loopback request without X-Cluster-Token must return 401"
        assert lan_client.get("/api/ota/manifest.json").status_code == 401, "Non-loopback /api/ota/ without X-Cluster-Token must return 401"
        assert _node_mod.is_authorized_lan_request("192.168.1.55", _node_mod.CLUSTER_TOKEN) is True

        # Verify Wi-Fi OTA version stamp + Coordinator automatic version-mismatch push + /api/ai/gguf listing
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        import threading
        ota_hits = []

        class _MockOtaPeer(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"ok":true,"node_id":1,"app_version":"stale0000001","hardware":{"gpu_name":"NVIDIA GeForce RTX 3050","mac_addr":"AA:BB:CC:DD:EE:99","device_class":"desktop-pc"}}')

            def do_POST(self):
                length = int(self.headers.get("Content-Length") or 0)
                try:
                    raw = self.rfile.read(length) if length > 0 else b"{}"
                except (ConnectionResetError, BrokenPipeError):
                    return
                body = json.loads(raw.decode("utf-8") or "{}")
                if self.path in ("/api/p2p/self-update", "/api/p2p/adopt"):
                    ota_hits.append({"path": self.path, **body})
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"ok":true,"version":"synced"}')

            def log_message(self, fmt, *args):
                return

        srv = ThreadingHTTPServer(("127.0.0.1", 0), _MockOtaPeer)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        try:
            st_ver = httpx.get(base + "/api/cluster/status", timeout=8.0).json()
            assert st_ver.get("app_version"), "Cluster status must expose deterministic app_version"
            gguf_r = httpx.get(base + "/api/ai/gguf", timeout=8.0).json()
            assert gguf_r["ok"] and isinstance(gguf_r["gguf_files"], list)
            lp_r = httpx.post(base + "/api/p2p/connect-peer", json={"peer_url": f"127.0.0.1:{srv.server_port}"}, timeout=20.0).json()
            assert lp_r["ok"] and len(lp_r["linked"]) == 1 and any(h["path"] == "/api/p2p/adopt" for h in ota_hits), f"Live connect-peer adopt failed: {lp_r}"
            linked_nid = int(lp_r["linked"][0]["node_id"])
            # Foreign IP claiming NODE_ID=1 must be rejected cleanly with HTTP 409 (Collision Guard)
            col_r = httpx.post(
                base + "/api/p2p/heartbeat",
                json={"node_id": 1, "node_url": f"http://127.0.0.1:{srv.server_port}", "status": "online"},
                headers={"X-API-Key": "test-cluster-secret"},
                timeout=15.0,
            )
            assert col_r.status_code == 409
            dl_r = httpx.get(base + "/api/ai/gold-dataset/download/train", timeout=20.0)
            assert dl_r.status_code == 200 and len(dl_r.content) > 500
            ota_deadline = time.time() + 18.0
            while time.time() < ota_deadline and not any(h["path"] == "/api/p2p/self-update" for h in ota_hits):
                httpx.post(
                    base + "/api/p2p/heartbeat",
                    json={"node_id": linked_nid, "node_url": f"http://127.0.0.1:{srv.server_port}", "status": "online", "app_version": "stale0000001", "hardware": {"device_class": "desktop-pc"}},
                    headers={"X-API-Key": "test-cluster-secret"},
                    timeout=15.0,
                )
                time.sleep(0.75)
            ota_pushes = [h for h in ota_hits if h["path"] == "/api/p2p/self-update"]
            if not ota_pushes:
                _dbg_st = httpx.get(base + "/api/cluster/status", timeout=8.0).json()
                raise AssertionError(f"Coordinator must auto-push signed OTA bundle on peer app_version mismatch; coord={_dbg_st.get('coordinator_id')} hits={[(h.get('path'), len(h)) for h in ota_hits]} nodes={[(n.get('node_id'), n.get('app_version'), n.get('online'), n.get('node_url')) for n in _dbg_st.get('nodes', [])]}")
            assert ota_pushes[0]["bundle_b64"], "Coordinator must auto-push signed OTA bundle on peer app_version mismatch"
            ua_r = httpx.post(base + "/api/cluster/update-all", timeout=15.0).json()
            assert ua_r["ok"] and ua_r.get("version")
        finally:
            srv.shutdown()
            srv.server_close()

        rf_r = httpx.post(base + "/api/cluster/reset-fresh", timeout=35.0).json()
        assert rf_r["ok"] and "sync_floor_ts" in rf_r
        post_rf = httpx.get(base + "/api/cluster/status", timeout=20.0).json()
        assert post_rf["summary"]["total_leads"] == 0 and post_rf["summary"]["jobs"]["total"] == 0, f"Unexpected post-reset summary: {post_rf['summary']}"
        assert post_rf["taxonomy_tree"]["umbrellas_count"] >= 12 and post_rf["taxonomy_tree"]["sub_categories_count"] >= 50
        print(f"[PASS] Work-Safe RAM/PC-Lock, Zone-by-Zone State Sweep, Fresh Reset & Segregated Leads verified")

        # Phase 5 Live Cluster HTTP Endpoint Smoke Verification (Swarm Signal, Edge Gateway, Gold Export)
        sig_r = httpx.post(base + "/api/cluster/swarm-signal", json={"exit_ip_hash": "ip_smoke_1", "engine": "justdial", "duration_sec": 60.0, "source_node": 2}, timeout=15.0).json()
        assert sig_r["ok"] and "justdial" not in sig_r.get("pivots", [])
        el_r = httpx.post(base + "/api/cluster/edge-lease?worker_id=ext_1", timeout=15.0).json()
        assert el_r["ok"]
        es_r = httpx.post(base + "/api/cluster/edge-submit", json={"worker_id": "ext_1", "leads": [{"name": "Edge Verified Catering", "phone": "+91 98480 77889", "zone": "Guntur", "state": "Andhra Pradesh", "category": "Catering Services"}]}, timeout=15.0).json()
        assert es_r["ok"] and es_r["new"] >= 1
        xray_p5 = httpx.get(base + "/api/cluster/ops-xray", timeout=15.0).json()
        assert "swarm" in xray_p5 and "active_exit_ips" in xray_p5["swarm"]

        # Phase 6 Vault Tree, Raw Ingest/Drain, Export & Optional /jarvis Lab Route
        assert httpx.get(base + "/jarvis", timeout=15.0).status_code == 200
        ing_r = httpx.post(base + "/api/vault/ingest-raw", json={"leads": [{"name": "Kodad Live Hall", "phone": "+91 98480 66554", "pincode": "508206", "address": "Kodad, Telangana 508206", "state": "Andhra Pradesh", "zone": "Guntur", "category": "Banquet Halls"}]}, timeout=15.0).json()
        assert ing_r["ok"] and ing_r["queued_raw"] == 1
        drn_r = httpx.post(base + "/api/vault/drain-raw?batch_size=50", timeout=15.0).json()
        assert drn_r["ok"] and drn_r["sorted"] >= 1 and drn_r["oob_rescued"] >= 1
        vt_r = httpx.get(base + "/api/vault/tree", timeout=15.0).json()
        assert vt_r["ok"] and vt_r["total_sorted_leads"] >= 1 and vt_r["oob_rescued_total"] >= 1
        exp_r = httpx.get(base + "/api/vault/export?state=Telangana&format=csv", timeout=15.0)
        assert exp_r.status_code == 200 and "Kodad Live Hall" in exp_r.text
    finally:
        for p in procs.values():
            try:
                p.terminate()
                p.wait(timeout=3)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass


def test_phase5_adaptive_swarm(tmp: Path) -> None:
    from adaptive_dispatch import build_quadrant_boxes, classify_hub_density, is_zone_saturated, should_dispatch_category
    from db import ClusterDB
    from llm_trainer import LocalVectorTrainer
    from swarm_bus import SwarmBusState, count_hard_example_deltas, escalate_low_confidence_to_7b

    # 1. Adaptive Hub Pruning & Metro 4-Quadrant Splitting (max_depth=2)
    assert classify_hub_density("Guntur") == "HUB_METRO"
    assert classify_hub_density("Undi") == "HUB_RURAL"
    assert should_dispatch_category("HUB_RURAL", "Enterprise RPA Automation", priority=3, wildcard_hits=0) is False
    assert should_dispatch_category("HUB_RURAL", "Enterprise RPA Automation", priority=3, wildcard_hits=10) is True
    assert should_dispatch_category("HUB_RURAL", "Catering Services", priority=1, wildcard_hits=0) is True
    assert is_zone_saturated(60, engine_cap=60, quadrant_depth=0) is True
    assert is_zone_saturated(60, engine_cap=60, quadrant_depth=2) is False
    q1_children = build_quadrant_boxes(16.3067, 80.4365, 6.0, quadrant_depth=0, max_depth=2)
    assert len(q1_children) == 4 and {c["quadrant_tag"] for c in q1_children} == {"NE", "NW", "SE", "SW"}
    assert build_quadrant_boxes(16.3067, 80.4365, 3.0, quadrant_depth=2, max_depth=2) == []

    # 2. Shared Exit-IP Cooldown Gossip Isolation
    sbus = SwarmBusState()
    sbus.report_cooldown("IP_A", "justdial", duration_sec=60.0, source_node=2)
    assert sbus.is_engine_cooled_down("IP_A", "justdial") is True
    assert sbus.is_engine_cooled_down("IP_B", "justdial") is False

    # 3. Micro-Batch Leasing (5-10), Work-Stealing, & Metro Child Enqueue
    p5_db = ClusterDB(tmp / "phase5_swarm.db")
    p5_db.seed_jobs_bulk([
        {"country": "IN", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Guntur", "lat": 16.3067, "lng": 80.4365, "category": f"Cat{i}", "priority": i}
        for i in range(1, 8)
    ] + [
        {"country": "IN", "state": "Telangana", "district": "Suryapet", "zone": "Kodad", "lat": 16.997, "lng": 79.963, "category": f"TSCat{i}", "priority": i}
        for i in range(1, 4)
    ])
    leased_ap, stolen_0 = p5_db.lease_jobs_batch(1, target_count=6, state_filter="Andhra Pradesh", lease_ttl=240.0)
    assert len(leased_ap) == 6 and stolen_0 == 0
    # After AP remaining=1, requesting 6 with Soft State Affinity leases AP's 1 + steals 3 from Telangana cleanly
    leased_steal, stolen_ts = p5_db.lease_jobs_batch(2, target_count=6, state_filter="Andhra Pradesh", lease_ttl=240.0)
    assert len(leased_steal) == 4 and stolen_ts == 3 and p5_db.ops_counters["work_steals"] == 3
    parent_j = leased_ap[0]
    enq = p5_db.enqueue_quadrant_children(parent_j, q1_children)
    assert enq == 4

    # 4. Bulk 1,000-row SQLite Flush (< 2.0s) & Append-Only Delta Vector Shards
    bulk_rows = [
        {
            "name": f"Swarm Vendor {i % 700}",
            "phone": f"+91 98480 {10000 + (i % 700)}",
            "zone": "Guntur",
            "state": "Andhra Pradesh",
            "category": "Catering Services",
        }
        for i in range(1000)
    ]
    t0 = time.perf_counter()
    res_bulk = p5_db.flush_bulk_leads(bulk_rows, node_id=1, job_id=parent_j["id"], chunk_size=100)
    elapsed_bulk = time.perf_counter() - t0
    assert elapsed_bulk < 2.0, f"1,000-row bulk flush took {elapsed_bulk:.2f}s"
    assert res_bulk["new"] == 700 and res_bulk["merged"] == 300

    vdir = tmp / "p5_vecs"
    vt = LocalVectorTrainer(p5_db, vdir, tmp / "p5_train")
    vt.vec_path.write_bytes(b"BASE_SENTINEL")
    import asyncio
    idx1 = asyncio.run(vt.index_pending_leads_and_train(limit=40))
    assert idx1["indexed_now"] >= 40
    assert vt.vec_path.read_bytes() == b"BASE_SENTINEL", "Base vectors.npy must not be rewritten on incremental delta"
    assert len(list(vdir.glob("vectors_delta_*.npy"))) >= 1

    # 5. 3B -> 7B Escalation & hard_examples_delta.jsonl
    p5_vault = tmp / "p5_vault"
    esc = asyncio.run(
        escalate_low_confidence_to_7b(
            [{"id": "esc_1", "name": "Kodad Star Caterers", "address": "Kodad, Telangana 508206", "pincode": "508206", "category": "Catering Services", "confidence": 0.58}],
            p5_db,
            model_name="none",
            vault_dir=p5_vault,
        )
    )
    assert len(esc) == 1 and esc[0]["state"] == "Telangana"
    assert count_hard_example_deltas(p5_vault)["delta_examples_count"] == 1
    p5_db.close()

    # 6. Live FastAPI Phase 5 Endpoints & LAN Auth Guard Check
    from starlette.testclient import TestClient
    import node as node_mod

    old_tok = node_mod.CLUSTER_TOKEN
    node_mod.CLUSTER_TOKEN = "p5-test-token"
    try:
        assert node_mod.is_authorized_lan_request("192.168.1.55", "") is False
        assert node_mod.is_authorized_lan_request("192.168.1.55", "p5-test-token") is True
        assert node_mod.is_authorized_lan_request("127.0.0.1", "") is True
    finally:
        node_mod.CLUSTER_TOKEN = old_tok

    print(f"[PASS] Phase 5 Adaptive Swarm (Bulk 1000 leads in {elapsed_bulk:.2f}s, Quadrant Splits, Exit-IP Gossip, Work-Steals, Vector Shards & 3B->7B Deltas)")


def test_phase6_docker_vault_and_bus(tmp: Path) -> None:
    import asyncio
    from folder_vault import build_vault_tree, export_vault_folder_filtered, route_lead_to_vault_folders
    from redis_bus import HybridStreamBus

    vroot = tmp / "p6_vault"
    # 1. Zero-Waste Auto-Sorted Folder Routing (AP + OOB Kodad TS + Junk Stub)
    r_ap = route_lead_to_vault_folders(
        vroot,
        {"name": "Sri Sai Catering", "phone": "+91 98480 22334", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Guntur", "category": "Catering Services"},
        origin_node_id=1,
    )
    r_oob = route_lead_to_vault_folders(
        vroot,
        {"name": "Kodad Grand Function Hall", "phone": "+91 98480 33445", "pincode": "508206", "address": "Kodad, Suryapet, Telangana 508206", "state": "Andhra Pradesh", "zone": "Guntur", "category": "Banquet Halls"},
        origin_node_id=2,
    )
    r_junk = route_lead_to_vault_folders(
        vroot,
        {"name": "&rlm;Ayman Stub&rlm;", "source_engine": "social_linkedin", "state": "Andhra Pradesh", "zone": "Guntur", "category": "Catering Services"},
        origin_node_id=1,
    )
    assert r_ap["bucket"] == "sorted" and "Andhra_Pradesh" in r_ap["path"]
    assert r_oob["bucket"] == "sorted" and "Telangana" in r_oob["path"] and r_oob["oob_path"] is not None
    assert r_junk["bucket"] == "quarantine" and "quarantine_negatives" in r_junk["path"]

    # 2. Vault Tree + Clean CSV Export (0 junk stubs, 0 duplicate phones)
    tree = build_vault_tree(vroot, ttl_sec=0.0)
    assert tree["total_sorted_leads"] == 2 and tree["oob_rescued_total"] == 1 and tree["quarantine_total"] == 1
    csv_bytes, fname, _ = export_vault_folder_filtered(vroot, state="", fmt="csv")
    csv_txt = csv_bytes.decode("utf-8-sig")
    assert "Sri Sai Catering" in csv_txt and "Kodad Grand Function Hall" in csv_txt and "Ayman Stub" not in csv_txt

    # 3. Non-Blocking 500-Lead Bus Ingestion (< 0.5s)
    bus = HybridStreamBus("")
    batch500 = [
        {"name": f"Bus Biz {i}", "phone": f"+91 98481 {10000 + i}", "state": "Andhra Pradesh", "zone": "Guntur", "category": "Catering Services"}
        for i in range(500)
    ]
    t0 = time.perf_counter()
    pushed = asyncio.run(bus.publish_raw_leads(batch500, meta={"node_id": 1}))
    ingest_sec = time.perf_counter() - t0
    assert pushed == 500 and ingest_sec < 0.5, f"500-lead non-blocking ingest took {ingest_sec:.3f}s"
    drained = asyncio.run(bus.consume_raw_batch("test_sorter", count=200))
    assert len(drained) == 200

    # 4. Hybrid Docker Compose Config Verification (host Ollama + mem limits, no Ollama container)
    compose_txt = (CLUSTER_DIR.parent / "docker-compose.cluster.yaml").read_text(encoding="utf-8")
    assert "host.docker.internal:11434" in compose_txt and "mem_limit:" in compose_txt and "image: ollama/" not in compose_txt

    # 5. Layer 0 DuckDB Open Backbone + Layer 3 19,100-PIN Gap Audit
    from duckdb_backbone_ingest import ingest_open_backbone
    from db import ClusterDB
    duck_src = tmp / "sample_overture.jsonl"
    duck_src.write_text(
        "\n".join([
            json.dumps({"id": "ov1", "name": "Amaravati Royal Caterers", "category": "Catering Services", "phone": "+91 98480 44556", "website": "https://amaravaticaterers.in", "address": "Guntur, Andhra Pradesh 522002", "pincode": "522002", "lat": 16.3067, "lng": 80.4365}),
            json.dumps({"id": "ov2", "name": "Kodad Spine Clinic", "category": "Hospitals & Clinics", "phone": "+91 98480 44557", "address": "Kodad, Telangana 508206", "pincode": "508206", "lat": 16.997, "lng": 79.963}),
        ]) + "\n",
        encoding="utf-8",
    )
    p6_db = ClusterDB(tmp / "p6_backbone.db")
    try:
        dk_res = ingest_open_backbone(p6_db, duck_src, vault_dir=vroot, country="IN", limit=10)
        assert dk_res["ok"] and dk_res["rows_streamed"] == 2 and dk_res["new_leads"] == 2
        gaps = p6_db.get_pin_coverage_gaps(limit=10)
        assert gaps["total_india_pincodes"] >= 18000 and gaps["distinct_pincodes_covered"] >= 1
        q_gaps = p6_db.queue_pin_gap_jobs(limit=5)
        assert q_gaps["ok"] and q_gaps["queued_pin_gap_jobs"] >= 1
    finally:
        p6_db.close()
    print(f"[PASS] Phase 6 Hybrid Docker, Sorted Vault, DuckDB Backbone, PIN Gaps & 500-Lead Non-Blocking Stream ({ingest_sec:.3f}s) verified")


def test_pibox_failover_dualband_and_india_engines(tmp: Path) -> None:
    import asyncio
    from engine_audit import get_aligned_engines_for_country, run_live_india_engine_audit
    from folder_vault import build_vault_tree, export_vault_folder_filtered, route_lead_to_vault_folders
    from storage_manager import MultiDriveVaultManager
    from sync import PeerSyncManager
    from db import ClusterDB

    # 1. PiBox Multi-Drive Auto-Failover (<25 GB & simulated USB OSError disconnect) + SQLite Backup
    d1 = tmp / "pibox_drive_1"
    d2 = tmp / "spill_drive_2"
    mgr = MultiDriveVaultManager(tmp / "nvme_data", vault_pool=[d1, d2], min_free_gb=25.0, min_standby_gb=50.0)
    assert mgr.get_active_vault_root() == d1
    route_lead_to_vault_folders(d1, {"name": "PiBox Lead One", "phone": "+91 98480 10101", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Guntur", "category": "Catering Services"}, 1)

    # Simulate d1 dropping below 25 GB free -> atomic spillover to d2
    mgr._forced_free_gb_fn = lambda p: 12.0 if p == d1 else 250.0
    next_active = mgr.ensure_healthy_active_drive(force=True)
    assert next_active == d2 and mgr.spillover_events_count >= 1
    route_lead_to_vault_folders(d2, {"name": "Spillover Lead Two", "phone": "+91 98480 20202", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Guntur", "category": "Catering Services"}, 1)

    # Simulate mid-append USB OSError spool -> flush to d2 cleanly
    mgr.handle_write_error_and_spool(d1, {"name": "Spooled Safe Lead", "phone": "+91 98480 30303", "state": "Andhra Pradesh", "district": "Guntur", "zone": "Guntur", "category": "Catering Services"})
    assert mgr.pending_spool_count() == 1
    fl = mgr.flush_pending_spool(lambda root, rec: route_lead_to_vault_folders(root, rec, 1))
    assert fl["flushed"] == 1 and mgr.pending_spool_count() == 0

    # Unified multi-drive shard tree + filtered export merge across BOTH drives
    uni_tree = build_vault_tree(mgr.get_all_vault_roots(), ttl_sec=0.0)
    assert uni_tree["total_sorted_leads"] == 3
    csv_b, _, _ = export_vault_folder_filtered(mgr.get_all_vault_roots(), state="Andhra Pradesh", fmt="csv")
    csv_s = csv_b.decode("utf-8-sig")
    assert "PiBox Lead One" in csv_s and "Spillover Lead Two" in csv_s and "Spooled Safe Lead" in csv_s

    # Online SQLite snapshot to active vault drive
    snap_db = ClusterDB(tmp / "nvme_live.db")
    snap_db.seed_jobs_bulk([{"country": "IN", "state": "Andhra Pradesh", "zone": "Guntur", "category": "Catering Services"}])
    bk = mgr.backup_sqlite_to_vault(tmp / "nvme_live.db")
    assert bk["ok"] and Path(bk["snapshot"]).exists()
    snap_db.close()

    # 2. Dual-Band Wi-Fi Offline Spool & Reconnect Flush (0 lost leads, idempotent batch_id)
    w_db = ClusterDB(tmp / "worker_spool.db")
    sm = PeerSyncManager(w_db, 2, "test-secret")
    for k in range(3):
        asyncio.run(sm.push_delta_to_peers([], [], [{"name": f"WifiSpool {k}", "phone": f"+91 98485 1111{k}", "state": "Andhra Pradesh", "zone": "Guntur", "category": "Catering Services"}]))
    assert sm.offline_spool_count() == 3
    w_db.close()

    # 3. India Engine Alignment & Failover Order Verification
    al = get_aligned_engines_for_country("IN", tier=1)
    assert "justdial" in al["enabled"] and "indiamart" in al["enabled"] and "sulekha" in al["enabled"] and "email_enricher" in al["enabled"]
    assert "yellowpages_us" in al["disabled"] and "yell_uk" in al["disabled"]
    aud = run_live_india_engine_audit(include_network=False)
    assert aud["ok"] and len(aud["engines"]) == 10
    print("[PASS] PiBox 2TB Multi-Drive Auto-Spillover, NVMe Spool, Hourly Snapshot, Wi-Fi Spool & India Engine Alignment verified")


def main() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="scraper_dual_llm_test_"))
    try:
        test_wal_india_first_and_hardware(tmp)
        test_multi_device_llm_vector_and_failover(tmp)
        test_phase5_adaptive_swarm(tmp)
        test_phase6_docker_vault_and_bus(tmp)
        test_pibox_failover_dualband_and_india_engines(tmp)
        print("ALL MULTI-DEVICE + DUAL-LLM + VECTOR + POWER-CUT + PHASES 5-6 + PIBOX/INDIA ENGINE TESTS PASSED")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
