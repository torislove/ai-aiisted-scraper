"""
windows-cluster/bootstrap_node.py
Zero-touch hardware discovery & auto-provisioner for attaching ANY Windows PC or Laptop.
Detects NVIDIA/AMD/CPU/Laptop hardware, assigns/pulls only small cool Ollama models,
auto-joins an active coordinator via POST /api/p2p/join, and writes local .env.
"""

from __future__ import annotations

import argparse
import os
import shutil
import socket
import subprocess
import time
from pathlib import Path

import httpx

from hardware import get_hardware_telemetry


BASE_DIR = Path(__file__).resolve().parent


def detect_lan_ip(target_host: str = "8.8.8.8") -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect((target_host, 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def pull_small_ollama_models(hw: dict) -> None:
    ollama_bin = shutil.which("ollama")
    if not ollama_bin:
        print("[Bootstrap] Ollama CLI not found — deterministic guard + local fast vector embeddings will still run cleanly.")
        return

    model = hw.get("llm_model") or "qwen2.5:0.5b"
    if model == "none":
        return

    # Only pull small, cool-running models matched to this device (0.5b laptop, 1.5b desktop)
    try:
        r = httpx.get("http://127.0.0.1:11434/api/tags", timeout=2.5)
        if r.status_code != 200:
            print("[Bootstrap] Ollama service not listening on :11434 yet; start Ollama and models pull cleanly.")
            return
        existing = {str(m.get("name") or "") for m in r.json().get("models") or []}
        to_pull = [model]
        if hw.get("can_vector_host"):
            to_pull.append("nomic-embed-text")
        for m in to_pull:
            if any(e == m or e.startswith(f"{m}:") for e in existing):
                print(f"[Bootstrap] Model '{m}' already cached locally.")
                continue
            print(f"[Bootstrap] Pulling small cool model '{m}'...")
            subprocess.run([ollama_bin, "pull", m], check=False, timeout=300)
    except Exception as exc:
        print(f"[Bootstrap] Skipping model pull (Ollama offline: {exc})")


def main() -> None:
    p = argparse.ArgumentParser(description="Auto-configure and join this computer to the Scraper P2P cluster.")
    p.add_argument("--coordinator-url", default="", help="Existing cluster node URL, e.g. http://192.168.1.101:8000")
    p.add_argument("--node-id", type=int, default=0, help="Explicit NODE_ID (0 = auto-assign from coordinator)")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--api-key", default="scraper-p2p-secret-key")
    p.add_argument("--pull-models", action="store_true")
    args = p.parse_args()

    hw = get_hardware_telemetry()
    hub = args.coordinator_url.strip().rstrip("/")
    local_ip = detect_lan_ip(hub.split("//")[-1].split(":")[0] if hub else "8.8.8.8")
    node_url = f"http://{local_ip}:{args.port}"

    assigned_id = args.node_id or 1
    peers_list: list[str] = []

    if hub:
        try:
            r = httpx.post(
                f"{hub}/api/p2p/join",
                headers={"X-API-Key": args.api_key},
                json={
                    "node_id": args.node_id if args.node_id > 0 else None,
                    "node_url": node_url,
                    "mac_addr": hw.get("mac_addr", ""),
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
                if hub not in peers_list and hub != node_url:
                    peers_list.append(hub)
                print(f"[Bootstrap] Joined cluster at {hub} as Node #{assigned_id}!")
        except Exception as exc:
            print(f"[Bootstrap] Could not reach {hub} right now ({exc}); writing offline-ready .env.")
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
        f"OLLAMA_MONITOR_MODEL={hw.get('llm_model', 'qwen2.5:0.5b')}",
        "OLLAMA_EMBED_MODEL=nomic-embed-text",
        f"MAX_GPU_TEMP_C={hw.get('max_gpu_temp_c', 74)}",
        "UPS_MIN_BATTERY_PCT=25",
        "SCRAPER_BRIDGE_MODE=real",
        "ENABLE_TLS_SIDECAR=1",
        "AUTO_SEED_ON_BOOT=1" if assigned_id == 1 else "AUTO_SEED_ON_BOOT=0",
    ]
    if hw.get("llm_backend") == "vulkan":
        env_lines.append("OLLAMA_VULKAN=1")

    env_path = BASE_DIR / ".env"
    env_path.write_text("\n".join(env_lines) + "\n", encoding="utf-8")
    print(f"[Bootstrap] Wrote hardware-tuned {env_path} for {hw['device_class']} ({hw['gpu_name']}, model={hw['llm_model']}).")


if __name__ == "__main__":
    main()
