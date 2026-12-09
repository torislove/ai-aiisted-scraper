"""
windows-cluster/bootstrap_node.py
Zero-touch hardware discovery & Wi-Fi auto-provisioner for attaching ANY Windows PC or Laptop.
Listens for Wi-Fi UDP beacons if no --coordinator-url is supplied, detects active NIC MAC + GPU/CPU,
installs tiny cool Ollama models, joins cluster, and writes unbottlenecked local .env.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import httpx

from discovery import BEACON_PORT, detect_lan_ip_and_mac
from hardware import get_hardware_telemetry


BASE_DIR = Path(__file__).resolve().parent


def sniff_wifi_coordinator(timeout_sec: float = 3.5) -> str:
    """Listens briefly on UDP port 49152 to auto-discover an active cluster node on Wi-Fi."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("0.0.0.0", BEACON_PORT))
        sock.settimeout(0.5)
        deadline = time.time() + timeout_sec
        best_url = ""
        best_id = 999999
        while time.time() < deadline:
            try:
                data, _ = sock.recvfrom(4096)
                obj = json.loads(data.decode("utf-8"))
                payload = obj.get("payload") or {}
                nid = int(payload.get("node_id") or 0)
                url = str(payload.get("node_url") or "").rstrip("/")
                if nid > 0 and url and nid < best_id:
                    best_id = nid
                    best_url = url
            except socket.timeout:
                continue
            except Exception:
                continue
        return best_url
    except Exception:
        return ""
    finally:
        sock.close()


def scan_lan_for_coordinator(lan_ip: str, port: int = 8000, timeout_sec: float = 2.0) -> str:
    """Fast parallel subnet TCP probe when Wi-Fi routers block UDP broadcast (:49152)."""
    parts = str(lan_ip or "").split(".")
    if len(parts) != 4 or parts[0] == "127":
        return ""
    prefix = ".".join(parts[:3])
    candidates = [f"http://{prefix}.{i}:{port}" for i in range(1, 255) if f"{prefix}.{i}" != lan_ip]

    def _probe(url: str):
        try:
            r = httpx.get(f"{url}/api/health", timeout=0.65)
            if r.status_code == 200:
                d = r.json()
                if d.get("ok"):
                    return (int(d.get("coordinator_id") or d.get("node_id") or 999), url)
        except Exception:
            pass
        return None

    hits = []
    with ThreadPoolExecutor(max_workers=48) as ex:
        futs = [ex.submit(_probe, u) for u in candidates]
        deadline = time.time() + timeout_sec
        for f in as_completed(futs):
            res = f.result()
            if res:
                hits.append(res)
            if time.time() > deadline and hits:
                break
    if not hits:
        return ""
    hits.sort(key=lambda x: x[0])
    return hits[0][1]


def pull_small_ollama_models(hw: dict) -> None:
    ollama_bin = shutil.which("ollama")
    if not ollama_bin:
        print("[Bootstrap] Ollama CLI not found — deterministic guard + local vector store will still run cleanly.")
        return

    model = hw.get("llm_model") or "qwen2.5:0.5b"
    if model == "none":
        return

    try:
        r = httpx.get("http://127.0.0.1:11434/api/tags", timeout=2.5)
        if r.status_code != 200:
            print("[Bootstrap] Ollama daemon not listening on :11434 yet; skipping pull.")
            return
        existing = {str(m.get("name") or "") for m in r.json().get("models") or []}
        to_pull = [model]
        j_model = hw.get("jarvis_model") or model
        if j_model and j_model != "none" and j_model != model:
            to_pull.append(j_model)
        if hw.get("can_vector_host"):
            to_pull.append("nomic-embed-text")
        for m in to_pull:
            if any(e == m or e.startswith(f"{m}:") for e in existing):
                print(f"[Bootstrap] Model '{m}' already cached locally.")
                continue
            print(f"[Bootstrap] Pulling tiny cool model '{m}'...")
            subprocess.run([ollama_bin, "pull", m], check=False, timeout=300)
    except Exception as exc:
        print(f"[Bootstrap] Skipping model pull ({exc})")


def main() -> None:
    p = argparse.ArgumentParser(description="Auto-configure and join this computer to the Scraper Wi-Fi P2P cluster.")
    p.add_argument("--coordinator-url", default="", help="Existing cluster node URL (blank = auto-discover over Wi-Fi)")
    p.add_argument("--node-id", type=int, default=0, help="Explicit NODE_ID (0 = auto-assign)")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--api-key", default="scraper-p2p-secret-key")
    p.add_argument("--pull-models", action="store_true")
    args = p.parse_args()

    hw = get_hardware_telemetry()
    lan_ip, mac_addr = detect_lan_ip_and_mac()
    node_url = f"http://{lan_ip}:{args.port}"

    hub = args.coordinator_url.strip().rstrip("/")
    if not hub and args.node_id != 1:
        print("[Bootstrap] Scanning Wi-Fi (UDP :49152) + LAN subnet for active cluster coordinator...")
        hub = sniff_wifi_coordinator(timeout_sec=3.2)
        if not hub:
            hub = scan_lan_for_coordinator(lan_ip, port=args.port, timeout_sec=2.0)
        if hub:
            print(f"[Bootstrap] Found active cluster on LAN at {hub}!")

    assigned_id = args.node_id or 1
    peers_list: list[str] = []

    if hub and hub != node_url:
        try:
            r = httpx.post(
                f"{hub}/api/p2p/join",
                headers={"X-API-Key": args.api_key},
                json={
                    "node_id": args.node_id if args.node_id > 0 else None,
                    "node_url": node_url,
                    "mac_addr": mac_addr,
                    "device_class": hw.get("device_class", "desktop-pc"),
                    "gpu_name": hw.get("gpu_name", ""),
                    "gpu_vendor": hw.get("gpu_vendor", "cpu"),
                    "capabilities": hw.get("capabilities", []),
                },
                timeout=6.0,
            )
            if r.status_code == 200:
                d = r.json()
                assigned_id = int(d["assigned_node_id"])
                for peer in d.get("peers") or []:
                    pu = str(peer.get("node_url") or "").rstrip("/")
                    if pu and pu != node_url:
                        peers_list.append(pu)
                if hub not in peers_list:
                    peers_list.append(hub)
                print(f"[Bootstrap] Auto-joined Wi-Fi cluster as Node #{assigned_id} (MAC {mac_addr})!")
        except Exception as exc:
            print(f"[Bootstrap] Coordinator {hub} unreachable right now ({exc}); peer discovery will connect when online.")
            peers_list = [hub]

    if args.pull_models:
        pull_small_ollama_models(hw)

    env_lines = [
        f"NODE_ID={assigned_id}",
        f"NODE_URL={node_url}",
        f"PEERS={','.join(sorted(set(peers_list)))}",
        f"API_KEY={args.api_key}",
        "HOST=0.0.0.0",
        f"PORT={args.port}",
        f"MACHINE_ROLE={hw.get('device_class', 'auto')}",
        "PERF_MODE=work_safe" if assigned_id == 1 else "PERF_MODE=balanced",
        f"OLLAMA_MONITOR_MODEL={hw.get('llm_model', 'qwen2.5:0.5b')}",
        f"OLLAMA_JARVIS_MODEL={hw.get('jarvis_model', hw.get('llm_model', 'qwen2.5:0.5b'))}",
        "OLLAMA_EMBED_MODEL=nomic-embed-text",
        f"MAX_GPU_TEMP_C={hw.get('max_gpu_temp_c', 74)}",
        "UPS_MIN_BATTERY_PCT=25",
        "SCRAPER_BRIDGE_MODE=real",
        "ENABLE_TLS_SIDECAR=1",
        "ENABLE_WIFI_DISCOVERY=1",
        "AUTO_SEED_ON_BOOT=1" if assigned_id == 1 else "AUTO_SEED_ON_BOOT=0",
    ]
    if hw.get("llm_backend") == "vulkan":
        env_lines.append("OLLAMA_VULKAN=1")

    env_path = BASE_DIR / ".env"
    env_path.write_text("\n".join(env_lines) + "\n", encoding="utf-8")
    if assigned_id != 1:
        # Clear any old isolated local pending/failed jobs when converting this PC into a Worker
        data_dir = BASE_DIR / "data"
        if data_dir.exists():
            import sqlite3
            for db_file in data_dir.glob("cluster_node_*.db"):
                try:
                    c = sqlite3.connect(str(db_file))
                    c.execute("DELETE FROM scrape_jobs WHERE status IN ('pending', 'failed')")
                    c.commit()
                    c.close()
                except Exception:
                    pass
    print(f"[Bootstrap] Configured Node #{assigned_id} · MAC={mac_addr} · Heap={hw['node_heap_mb']}MB · Slots={hw['worker_slots']} · LLM={hw['llm_model']}")


if __name__ == "__main__":
    main()
