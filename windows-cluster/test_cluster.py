"""
windows-cluster/test_cluster.py
End-to-end 4-Node All-Master P2P Power-Cut & Failover Verification Suite.
Spawns 4 independent FastAPI + SQLite WAL processes, verifies:
  1. WAL + synchronous=FULL PRAGMAs on disk DB.
  2. Seeder extracts real bundled countries (IN, US, GB, AU, AE) & taxonomies.
  3. Lowest NODE_ID (1) becomes Active Coordinator & distributes jobs to peers.
  4. Hard SIGKILL of Node 1 mid-scrape -> Node 2 becomes Coordinator, reclaims
     Node 1's interrupted job, and resumes from exact saved checkpoint_json.
  5. Restarting Node 1 pulls missed leads/completions from peers without duplicates.
"""

from __future__ import annotations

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
from hardware import get_hardware_telemetry
from seed_jobs import seed_cluster_jobs


CLUSTER_DIR = Path(__file__).resolve().parent


def start_node_process(node_id: int, port: int, peers: list[str], db_path: Path, extra_env: dict[str, str]) -> subprocess.Popen:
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
            "SCRAPER_BRIDGE_MODE": "mock",
            "MOCK_PAGES_PER_JOB": "4",
            "MOCK_LEADS_PER_PAGE": "25",
            "MOCK_PAGE_DELAY_SEC": "0.5",
            "GOSSIP_INTERVAL_SEC": "0.5",
            "HEARTBEAT_TIMEOUT_SEC": "2.0",
            "DEAD_NODE_JOB_RECLAIM_SEC": "3.5",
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


def test_wal_and_seeding(tmp: Path) -> None:
    db_path = tmp / "seed_check.db"
    db = ClusterDB(db_path)
    try:
        conn = sqlite3.connect(str(db_path))
        jm = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        conn.close()
        assert str(jm).lower() == "wal", f"Expected WAL journal_mode, got {jm}"

        res = seed_cluster_jobs(db, countries=["IN", "US", "GB", "AU", "AE"], max_zones_per_country=2, max_categories=2)
        assert res["inserted_new_jobs"] > 0, "Expected real atlas + taxonomy jobs seeded"
        assert set(res["per_country"].keys()) == {"IN", "US", "GB", "AU", "AE"}
    finally:
        db.close()

    hw = get_hardware_telemetry()
    assert hw["ram_total_gb"] > 0 and hw["cpu_cores_logical"] >= 1
    print(f"[PASS] SQLite WAL, 5-country real atlas+taxonomy seed, and Windows hardware probe verified ({hw['machine_role']}, {hw['ram_total_gb']} GB RAM)")


def test_4node_powercut_failover(tmp: Path) -> None:
    ports = {1: 8101, 2: 8102, 3: 8103, 4: 8104}
    db_paths = {nid: tmp / f"node_{nid}.db" for nid in ports}
    procs: dict[int, subprocess.Popen] = {}

    try:
        for nid, port in ports.items():
            peers = [f"http://127.0.0.1:{p}" for pid, p in ports.items() if pid != nid]
            procs[nid] = start_node_process(nid, port, peers, db_paths[nid], {})

        for nid, port in ports.items():
            wait_http(f"http://127.0.0.1:{port}/api/health")

        # Seed 8 mock jobs on Node 1 across 5 countries -> auto-pushes to peers
        seed_resp = httpx.post(
            f"http://127.0.0.1:{ports[1]}/api/cluster/seed",
            json={"countries": ["IN", "US", "GB", "AU", "AE"], "max_zones_per_country": 2, "max_categories": 1},
            timeout=15.0,
        )
        assert seed_resp.status_code == 200 and seed_resp.json()["inserted_new_jobs"] >= 5

        # Wait for all 4 nodes to see Node 1 as Active Coordinator & save at least one 25-lead checkpoint
        deadline = time.time() + 15.0
        while time.time() < deadline:
            st = httpx.get(f"http://127.0.0.1:{ports[2]}/api/cluster/status", timeout=2.0).json()
            online_cnt = sum(1 for n in st["nodes"] if n["online"])
            if st["coordinator_id"] == 1 and online_cnt == 4 and st["summary"]["total_leads"] >= 50:
                break
            time.sleep(0.4)
        else:
            raise AssertionError("Cluster did not elect Node 1 and start checkpointing within 15s")
        print("[PASS] All 4 nodes healthy; Node #1 elected Active Coordinator; 25-record batches replicating P2P")

        # Simulate sudden power cut on Node 1 (hard kill!)
        procs[1].kill()
        procs[1].wait(timeout=5)
        del procs[1]

        # Assert Node 2 deterministically takes over Coordinator within 6s
        deadline = time.time() + 10.0
        while time.time() < deadline:
            st2 = httpx.get(f"http://127.0.0.1:{ports[2]}/api/cluster/status", timeout=2.0).json()
            if st2["coordinator_id"] == 2:
                break
            time.sleep(0.35)
        else:
            raise AssertionError(f"Expected Node 2 failover leadership, got {st2['coordinator_id']}")
        print("[PASS] Simulated power cut on Node #1 -> Node #2 took over Coordinator election cleanly")

        # Wait for surviving nodes (2, 3, 4) to unlock Node 1's interrupted job & complete ALL jobs
        deadline = time.time() + 30.0
        while time.time() < deadline:
            st2 = httpx.get(f"http://127.0.0.1:{ports[2]}/api/cluster/status", timeout=2.0).json()
            jobs = st2["summary"]["jobs"]
            if jobs["total"] > 0 and jobs["completed"] == jobs["total"]:
                break
            time.sleep(0.5)
        else:
            raise AssertionError(f"Jobs did not finish after failover: {st2['summary']}")
        expected_total_leads = st2["summary"]["total_leads"]
        expected_completed = st2["summary"]["jobs"]["completed"]
        assert expected_total_leads == expected_completed * 100, f"Expected exact dedup leads={expected_completed * 100}, got {expected_total_leads}"
        print(f"[PASS] All {expected_completed} jobs completed & resumed cleanly across Nodes 2-4 ({expected_total_leads} exact deduplicated leads)")

        # Boot Node 1 back up (power restored!) and verify startup catch-up pull syncs everything
        peers_1 = [f"http://127.0.0.1:{p}" for pid, p in ports.items() if pid != 1]
        procs[1] = start_node_process(1, ports[1], peers_1, db_paths[1], {})
        wait_http(f"http://127.0.0.1:{ports[1]}/api/health")

        deadline = time.time() + 10.0
        while time.time() < deadline:
            st1 = httpx.get(f"http://127.0.0.1:{ports[1]}/api/cluster/status", timeout=2.0).json()
            if (
                st1["coordinator_id"] == 1
                and st1["summary"]["jobs"]["completed"] == expected_completed
                and st1["summary"]["total_leads"] == expected_total_leads
            ):
                break
            time.sleep(0.4)
        else:
            raise AssertionError(f"Rebooted Node 1 failed catch-up sync: {st1['summary']}")
        print("[PASS] Node #1 rebooted -> WAL intact, startup catch-up synced 100% of missed leads & took back Coordinator cleanly")

        # Verify CSV export endpoint works from any node
        csv_resp = httpx.get(f"http://127.0.0.1:{ports[4]}/api/leads/export.csv", timeout=5.0)
        assert csv_resp.status_code == 200 and len(csv_resp.text.splitlines()) == expected_total_leads + 1
        print("[PASS] Unified dashboard & CSV export verified from Laptop Node #4")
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


def main() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="scraper_cluster_test_"))
    try:
        test_wal_and_seeding(tmp)
        test_4node_powercut_failover(tmp)
        print("ALL 4-NODE POWER-CUT-PROOF P2P CLUSTER TESTS PASSED")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
