"""
windows-cluster/hardware.py
Universal Hardware, Multi-Vendor GPU (NVIDIA CUDA / AMD Vulkan / Intel / CPU),
Thermal Guard, MAC Address (Wake-on-LAN), and Battery/UPS Profiler.
Designed so NO PC or gaming laptop overheats during 24/7 cluster operation.
"""

from __future__ import annotations

import os
import platform
import shutil
import socket
import subprocess
import time
import uuid
from typing import Any, Dict, List, Optional

import psutil


_STATIC_GPU_CACHE: Optional[Dict[str, Any]] = None


def _get_mac_address() -> str:
    mac_num = uuid.getnode()
    if (mac_num >> 40) % 2:
        # Locally administered fallback; still return formatted bytes if real absent
        pass
    return ":".join(f"{(mac_num >> ele) & 0xFF:02X}" for ele in range(40, -1, -8))


def _probe_nvidia_smi() -> Optional[Dict[str, Any]]:
    if not shutil.which("nvidia-smi"):
        return None
    try:
        res = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,temperature.gpu,memory.used,memory.total,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=2.0,
        )
        if res.returncode != 0 or not res.stdout.strip():
            return None
        line = res.stdout.strip().splitlines()[0]
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 5:
            return None
        vram_total_mb = int(float(parts[3]))
        return {
            "gpu_vendor": "nvidia",
            "gpu_name": parts[0],
            "gpu_temp_c": int(float(parts[1])) if parts[1].replace(".", "", 1).isdigit() else None,
            "gpu_vram_used_mb": int(float(parts[2])) if parts[2].replace(".", "", 1).isdigit() else 0,
            "gpu_vram_total_gb": round(vram_total_mb / 1024.0, 2),
            "gpu_util_pct": int(float(parts[4])) if parts[4].replace(".", "", 1).isdigit() else 0,
            "cuda_supported": True,
        }
    except Exception:
        return None


def _probe_windows_static_gpu() -> Dict[str, Any]:
    global _STATIC_GPU_CACHE
    if _STATIC_GPU_CACHE is not None:
        return dict(_STATIC_GPU_CACHE)

    info: Dict[str, Any] = {
        "gpu_vendor": "cpu",
        "gpu_name": "Integrated / CPU Only",
        "gpu_temp_c": None,
        "gpu_vram_used_mb": 0,
        "gpu_vram_total_gb": 0.0,
        "gpu_util_pct": 0,
        "cuda_supported": False,
    }
    if platform.system() == "Windows":
        try:
            ps_cmd = (
                "Get-CimInstance Win32_VideoController | "
                "Select-Object Name,AdapterRAM | ConvertTo-Json -Compress"
            )
            res = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=3.0,
            )
            if res.returncode == 0 and res.stdout.strip():
                import json

                raw = json.loads(res.stdout)
                items = raw if isinstance(raw, list) else [raw]
                # Prefer discrete AMD/NVIDIA over Intel/Microsoft Basic Display
                def score(it: Dict[str, Any]) -> int:
                    nm = str(it.get("Name") or "").lower()
                    if "nvidia" in nm or "geforce" in nm or "rtx" in nm or "gtx" in nm:
                        return 3
                    if "radeon" in nm or "amd" in nm or "rx " in nm:
                        return 2
                    if "microsoft basic" in nm or "virtual" in nm:
                        return 0
                    return 1

                items.sort(key=score, reverse=True)
                best = items[0] if items else {}
                name = str(best.get("Name") or "").strip()
                ram_bytes = int(best.get("AdapterRAM") or 0)
                if ram_bytes < 0:
                    ram_bytes = 0
                low = name.lower()
                if "radeon" in low or "amd" in low or "rx " in low:
                    info["gpu_vendor"] = "amd"
                    info["gpu_name"] = name
                    info["gpu_vram_total_gb"] = round(max(ram_bytes / (1024 ** 3), 8.0 if "580" in low else 4.0), 1)
                elif "nvidia" in low or "rtx" in low or "gtx" in low:
                    info["gpu_vendor"] = "nvidia"
                    info["gpu_name"] = name
                    info["cuda_supported"] = True
                elif name:
                    info["gpu_name"] = name
        except Exception:
            pass

    _STATIC_GPU_CACHE = dict(info)
    return info


def detect_gpu_telemetry() -> Dict[str, Any]:
    forced_vendor = os.getenv("FORCE_GPU_VENDOR", "").strip().lower()
    nv = _probe_nvidia_smi()
    if nv is not None:
        return nv
    static_info = _probe_windows_static_gpu()
    if forced_vendor in ("nvidia", "amd", "cpu"):
        static_info["gpu_vendor"] = forced_vendor
    return static_info


def _detect_device_class(forced_role: str, has_battery: bool, os_name: str, total_ram_gb: float) -> str:
    clean = str(forced_role or "auto").strip().lower()
    if clean in ("pc", "desktop", "desktop-pc", "desktop-server"):
        return "desktop-server" if total_ram_gb >= 24.0 else "desktop-pc"
    if clean in ("laptop", "mobile-laptop"):
        return "laptop"
    if clean in ("mobile", "android", "mobile-android", "phone"):
        return "mobile-android"
    if "termux" in str(os.getenv("PREFIX", "")).lower() or "android" in os_name.lower():
        return "mobile-android"
    if has_battery:
        return "laptop"
    return "desktop-server" if total_ram_gb >= 24.0 else "desktop-pc"


def get_hardware_telemetry(
    forced_role: str = "auto",
    ups_min_battery_pct: int = 25,
) -> Dict[str, Any]:
    vm = psutil.virtual_memory()
    disk = psutil.disk_usage(os.path.abspath(os.sep))
    cpu_pct = psutil.cpu_percent(interval=None)
    cores_logical = psutil.cpu_count(logical=True) or 4
    cores_phys = psutil.cpu_count(logical=False) or max(2, cores_logical // 2)

    batt = None
    try:
        batt = psutil.sensors_battery()
    except Exception:
        batt = None

    has_battery = batt is not None
    total_ram_gb = round(vm.total / (1024 ** 3), 2)
    avail_ram_gb = round(vm.available / (1024 ** 3), 2)
    device_class = _detect_device_class(forced_role, has_battery, platform.platform(), total_ram_gb)

    power_plugged = bool(batt.power_plugged) if batt is not None else True
    battery_pct = int(round(batt.percent)) if batt is not None and batt.percent is not None else 100
    secs_left = int(batt.secsleft) if batt is not None and isinstance(batt.secsleft, (int, float)) and batt.secsleft >= 0 else -1

    gpu = detect_gpu_telemetry()
    gpu_vendor = gpu["gpu_vendor"]
    gpu_vram = float(gpu.get("gpu_vram_total_gb") or 0.0)
    gpu_temp = gpu.get("gpu_temp_c")

    # Anti-overheat thresholds tuned for 24/7 stability & laptop acoustics
    max_gpu_temp = int(os.getenv("MAX_GPU_TEMP_C", "72" if device_class == "laptop" else "75"))
    max_cpu_pct = float(os.getenv("MAX_CPU_PCT", "78" if device_class == "laptop" else "88"))
    gpu_hot = gpu_temp is not None and int(gpu_temp) >= max_gpu_temp
    cpu_hot = float(cpu_pct) >= max_cpu_pct
    thermal_throttled = bool(gpu_hot or cpu_hot)

    on_ups_battery = bool(has_battery and not power_plugged)
    should_emergency_drain = bool(on_ups_battery and battery_pct <= int(ups_min_battery_pct))

    # Auto-assign optimal TINY / COOL LLM & Capabilities for THIS exact hardware
    if device_class == "mobile-android":
        llm_model = "none"
        llm_backend = "none"
        can_cuda_train = False
        can_vector_host = False
        capabilities = ["osm_poi", "serp", "practo", "nppes", "contact_enrich"]
    elif device_class == "laptop":
        # Protect i7-10870H + GTX 1650 Ti 4GB from heating up
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:0.5b")
        llm_backend = "cuda" if gpu_vendor == "nvidia" else "cpu"
        can_cuda_train = os.getenv("ALLOW_LAPTOP_TRAIN", "0") == "1" and gpu_vendor == "nvidia" and gpu_vram >= 4.0 and power_plugged
        can_vector_host = False
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_lite"]
    elif gpu_vendor == "nvidia" and gpu_vram >= 5.5:
        # e.g. i7-7700 + RTX 3050 6 GB -> Real CUDA QLoRA 4-bit fine-tuning + fast small Ollama
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        llm_backend = "cuda"
        can_cuda_train = True
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_monitor", "cuda_qlora_trainer"]
    elif gpu_vendor == "amd":
        # e.g. i5-9500 + RX 580 8 GB -> Ollama Vulkan + Multi-Engine Scraping (no CUDA crash!)
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        llm_backend = "vulkan"
        can_cuda_train = False
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_vulkan"]
    elif total_ram_gb >= 24.0:
        # e.g. 18-core Intel + 31.3 GB RAM -> Primary Vector Store + Cool CPU Monitor LLM
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        llm_backend = "cpu"
        can_cuda_train = False
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_monitor", "vector_db_host"]
    else:
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:0.5b")
        llm_backend = "cpu"
        can_cuda_train = False
        can_vector_host = False
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich"]

    # Adaptive Engine Concurrency & Batch Size
    if should_emergency_drain:
        tier = "ups_emergency_drain"
        engine_concurrency = 1
        node_heap_mb = 1536
        batch_flush_size = 5
    elif on_ups_battery:
        tier = "battery_cool_saver"
        engine_concurrency = 2
        node_heap_mb = 2048
        batch_flush_size = 10
    elif thermal_throttled:
        tier = "thermal_cool_guard"
        engine_concurrency = 2 if device_class == "laptop" else 4
        node_heap_mb = 3072
        batch_flush_size = 15
    elif device_class == "mobile-android":
        tier = "mobile_lightweight"
        engine_concurrency = 2
        node_heap_mb = 512
        batch_flush_size = 10
    elif device_class == "laptop":
        tier = "laptop_cool_balanced"
        engine_concurrency = 4
        node_heap_mb = 3584
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    elif total_ram_gb >= 24.0 and avail_ram_gb >= 8.0:
        tier = "server_32gb_ultra"
        engine_concurrency = min(12, max(8, cores_phys))
        node_heap_mb = 6144
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    elif total_ram_gb >= 12.0 and avail_ram_gb >= 4.0:
        tier = "desktop_16gb_cool"
        engine_concurrency = min(8, max(4, cores_phys))
        node_heap_mb = 4096
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    else:
        tier = "compact_safe"
        engine_concurrency = 3
        node_heap_mb = 2048
        batch_flush_size = 15

    return {
        "hostname": socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "mac_addr": _get_mac_address(),
        "machine_role": device_class,
        "device_class": device_class,
        "cpu_cores_logical": cores_logical,
        "cpu_cores_physical": cores_phys,
        "cpu_pct": round(float(cpu_pct), 1),
        "ram_total_gb": total_ram_gb,
        "ram_avail_gb": avail_ram_gb,
        "ram_used_pct": round(float(vm.percent), 1),
        "disk_free_gb": round(disk.free / (1024 ** 3), 1),
        **gpu,
        "max_gpu_temp_c": max_gpu_temp,
        "thermal_throttled": thermal_throttled,
        "llm_model": llm_model,
        "llm_backend": llm_backend,
        "can_cuda_train": can_cuda_train,
        "can_vector_host": can_vector_host,
        "capabilities": capabilities,
        "has_battery_sensor": has_battery,
        "power_plugged": power_plugged,
        "on_ups_battery": on_ups_battery,
        "battery_pct": battery_pct,
        "battery_secs_left": secs_left,
        "should_emergency_drain": should_emergency_drain,
        "tier": tier,
        "engine_concurrency": engine_concurrency,
        "node_heap_mb": node_heap_mb,
        "batch_flush_size": batch_flush_size,
        "sampled_at": time.time(),
    }
