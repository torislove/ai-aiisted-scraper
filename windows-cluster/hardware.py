"""
windows-cluster/hardware.py
Universal Hardware, Active-NIC MAC, Multi-Vendor GPU (NVIDIA CUDA / AMD Vulkan / CPU),
Thermal Guard, and Unbottlenecked Local System-RAM Allocator (Work-Safe / Balanced / Turbo).
Removes all 512 MB cloud bottlenecks locally while reserving foreground RAM on your main PC.
"""

from __future__ import annotations

import os
import platform
import shutil
import socket
import subprocess
import time
from typing import Any, Dict, List, Optional

import psutil

from discovery import detect_lan_ip_and_mac


_STATIC_GPU_CACHE: Optional[Dict[str, Any]] = None
_STATIC_CPU_CACHE: Optional[str] = None


def _probe_cpu_model() -> str:
    global _STATIC_CPU_CACHE
    if _STATIC_CPU_CACHE is not None:
        return _STATIC_CPU_CACHE
    name = platform.processor() or "Unknown CPU"
    if platform.system() == "Windows":
        try:
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            ) as k:
                val, _ = winreg.QueryValueEx(k, "ProcessorNameString")
                if val and str(val).strip():
                    name = " ".join(str(val).split())
        except Exception:
            pass
    _STATIC_CPU_CACHE = name
    return name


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
            import winreg

            key_path = r"SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
            items: List[Dict[str, Any]] = []
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as k:
                for i in range(16):
                    try:
                        sub = winreg.EnumKey(k, i)
                        with winreg.OpenKey(k, sub) as sk:
                            desc, _ = winreg.QueryValueEx(sk, "DriverDesc")
                            mem_bytes, _ = winreg.QueryValueEx(sk, "HardwareInformation.qwMemorySize")
                            items.append({"Name": str(desc), "VRAM_Bytes": int(mem_bytes)})
                    except OSError:
                        pass

            def score(it: Dict[str, Any]) -> int:
                nm = str(it.get("Name") or "").lower()
                if "nvidia" in nm or "geforce" in nm or "rtx" in nm or "gtx" in nm:
                    return 4
                if "radeon" in nm or "amd" in nm or "rx " in nm:
                    return 3
                if "microsoft basic" in nm or "virtual" in nm:
                    return 0
                return 1

            if items:
                items.sort(key=score, reverse=True)
                best = items[0]
                name = best["Name"].strip()
                vram_gb = round(max(0, best["VRAM_Bytes"]) / (1024 ** 3), 2)
                low = name.lower()
                if "radeon" in low or "amd" in low or "rx " in low:
                    info["gpu_vendor"] = "amd"
                    info["gpu_name"] = name
                    info["gpu_vram_total_gb"] = vram_gb
                elif "nvidia" in low or "rtx" in low or "gtx" in low:
                    info["gpu_vendor"] = "nvidia"
                    info["gpu_name"] = name
                    info["gpu_vram_total_gb"] = vram_gb
                    info["cuda_supported"] = True
                elif name:
                    info["gpu_name"] = name
                    info["gpu_vram_total_gb"] = vram_gb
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
    perf_mode: str = "balanced",
    override_slots: Optional[int] = None,
    override_concurrency: Optional[int] = None,
    override_heap_mb: Optional[int] = None,
) -> Dict[str, Any]:
    vm = psutil.virtual_memory()
    disk = psutil.disk_usage(os.path.abspath(os.sep))
    cpu_pct = psutil.cpu_percent(interval=None)
    cores_logical = psutil.cpu_count(logical=True) or 4
    cores_phys = psutil.cpu_count(logical=False) or max(2, cores_logical // 2)
    lan_ip, mac_addr = detect_lan_ip_and_mac()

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

    mode = str(perf_mode or os.getenv("PERF_MODE", "work_safe")).strip().lower()
    if mode not in ("work_safe", "balanced", "turbo"):
        mode = "work_safe"

    # Anti-overheat & quiet thresholds: keep Main PC cool <=68C / <=55% CPU in work_safe
    max_gpu_temp = int(os.getenv("MAX_GPU_TEMP_C", "68" if mode == "work_safe" else ("70" if device_class == "laptop" else "72")))
    max_cpu_pct = float(os.getenv("MAX_CPU_PCT", "55" if mode == "work_safe" else ("72" if device_class == "laptop" else "85")))
    gpu_hot = gpu_temp is not None and int(gpu_temp) >= max_gpu_temp
    cpu_hot = float(cpu_pct) >= max_cpu_pct
    thermal_throttled = bool(gpu_hot or cpu_hot)

    on_ups_battery = bool(has_battery and not power_plugged)
    should_emergency_drain = bool(on_ups_battery and battery_pct <= int(ups_min_battery_pct))

    # Small cool LLM & Model Training routing
    can_train_models = False
    train_backend = "none"
    if device_class == "mobile-android":
        llm_model, jarvis_model, llm_backend, can_cuda_train, can_vector_host = "none", "none", "none", False, False
        capabilities = ["osm_poi", "serp", "practo", "nppes", "contact_enrich"]
    elif device_class == "laptop" and gpu_vendor == "nvidia" and gpu_vram >= 3.5:
        # e.g. i7-10870H + GTX 1650 Ti 4 GB Laptop -> native CUDA 1.5B + cool laptop guard
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        jarvis_model = os.getenv("OLLAMA_JARVIS_MODEL", llm_model)
        llm_backend = "cuda"
        can_cuda_train = False
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "cuda_laptop_worker", "llm_monitor"]
    elif device_class == "laptop":
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:0.5b")
        jarvis_model = llm_model
        llm_backend = "cpu"
        can_cuda_train = False
        can_vector_host = False
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_lite"]
    elif gpu_vendor == "amd" and (gpu_vram >= 12.0 or total_ram_gb >= 24.0):
        # e.g. Primary PC: Core Ultra 5 + AMD Radeon RX 7600 XT 16 GB VRAM + 31.3 GB RAM
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        jarvis_model = os.getenv("OLLAMA_JARVIS_MODEL", "qwen2.5:7b")
        llm_backend = "vulkan"
        can_cuda_train = False
        can_train_models = True
        train_backend = "directml_and_classifier"
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_vulkan", "qwen7b_jarvis", "directml_trainer", "vector_db_host"]
    elif gpu_vendor == "nvidia" and gpu_vram >= 5.5:
        # e.g. i7-7700 + RTX 3050 6 GB -> CUDA QLoRA + Fast 3B Inference
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        jarvis_model = os.getenv("OLLAMA_JARVIS_MODEL", "qwen2.5:3b")
        llm_backend = "cuda"
        can_cuda_train = True
        can_train_models = True
        train_backend = "cuda_qlora"
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_monitor", "cuda_qlora_trainer"]
    elif gpu_vendor == "amd":
        # e.g. i5-9500 + RX 580 8 GB -> Ollama Vulkan + Multi-Engine Scraping
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        jarvis_model = os.getenv("OLLAMA_JARVIS_MODEL", "qwen2.5:1.5b")
        llm_backend = "vulkan"
        can_cuda_train = False
        can_train_models = total_ram_gb >= 15.0
        train_backend = "directml_and_classifier"
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_vulkan"]
    elif total_ram_gb >= 24.0:
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        jarvis_model = os.getenv("OLLAMA_JARVIS_MODEL", "qwen2.5:7b" if gpu_vram >= 10.0 else "qwen2.5:1.5b")
        llm_backend = "cpu"
        can_cuda_train = False
        can_train_models = True
        train_backend = "cpu_fast_classifier"
        can_vector_host = True
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich", "llm_monitor", "vector_db_host"]
    else:
        llm_model = os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:0.5b" if total_ram_gb >= 8.0 else "none")
        jarvis_model = llm_model
        llm_backend = "cpu"
        can_cuda_train = False
        can_vector_host = False
        capabilities = ["gosom", "gmap_direct", "directories", "osm_poi", "serp", "contact_enrich"]

    # Foreground desktop reserve so user can run other apps with zero heating or lag
    reserve_gb = 10.0 if mode == "work_safe" else (4.0 if mode == "balanced" else 2.5)
    usable_system_ram_gb = max(2.0, total_ram_gb - reserve_gb)

    if should_emergency_drain:
        tier = "ups_emergency_drain"
        worker_slots, engine_concurrency, node_heap_mb, batch_flush_size = 1, 1, 1536, 5
    elif on_ups_battery:
        tier = "battery_cool_saver"
        worker_slots, engine_concurrency, node_heap_mb, batch_flush_size = 1, 2, 2048, 10
    elif thermal_throttled:
        tier = "thermal_cool_guard"
        worker_slots = 1
        engine_concurrency = 3 if device_class == "laptop" else 4
        node_heap_mb, batch_flush_size = 2560, 15
    elif device_class == "mobile-android":
        tier = "mobile_lightweight"
        worker_slots, engine_concurrency, node_heap_mb, batch_flush_size = 1, 2, 512, 10
    elif mode == "work_safe":
        tier = "work_safe_quiet_desktop"
        worker_slots = 1
        engine_concurrency = 4
        node_heap_mb = min(4096, max(2048, int(usable_system_ram_gb * 256)))
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    elif mode == "turbo":
        tier = "local_10gb_ultraturbo"
        worker_slots = 4 if total_ram_gb >= 24.0 else (2 if device_class == "laptop" else 3)
        engine_concurrency = min(14, max(8, cores_logical)) if device_class != "laptop" else 6
        node_heap_mb = min(12288, max(4096, int(usable_system_ram_gb * 600)))
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    else:
        # Balanced: high-speed local system RAM while keeping main PC responsive & cool
        tier = "local_10gb_ultraturbo" if total_ram_gb >= 24.0 else "local_6gb_ultraturbo"
        worker_slots = 3 if total_ram_gb >= 24.0 else (1 if device_class == "laptop" else 2)
        engine_concurrency = min(12, max(6, cores_phys)) if device_class != "laptop" else 4
        node_heap_mb = min(10240, max(4096, int(usable_system_ram_gb * 512)))
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))

    if override_slots is not None and not should_emergency_drain:
        worker_slots = max(1, min(6, int(override_slots)))
    if override_concurrency is not None and not should_emergency_drain:
        engine_concurrency = max(1, min(16, int(override_concurrency)))
    if override_heap_mb is not None and not should_emergency_drain:
        node_heap_mb = max(1536, min(14336, int(override_heap_mb)))

    return {
        "hostname": socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "lan_ip": lan_ip,
        "mac_addr": mac_addr,
        "machine_role": device_class,
        "device_class": device_class,
        "perf_mode": mode,
        "cpu_model": _probe_cpu_model(),
        "cpu_cores_logical": cores_logical,
        "cpu_cores_physical": cores_phys,
        "cpu_pct": round(float(cpu_pct), 1),
        "ram_total_gb": total_ram_gb,
        "ram_avail_gb": avail_ram_gb,
        "ram_used_pct": round(float(vm.percent), 1),
        "ram_reserved_for_work_gb": reserve_gb,
        "disk_free_gb": round(disk.free / (1024 ** 3), 1),
        **gpu,
        "max_gpu_temp_c": max_gpu_temp,
        "thermal_throttled": thermal_throttled,
        "llm_model": llm_model,
        "jarvis_model": jarvis_model,
        "llm_backend": llm_backend,
        "can_cuda_train": can_cuda_train,
        "can_train_models": can_train_models,
        "train_backend": train_backend,
        "can_vector_host": can_vector_host,
        "capabilities": capabilities,
        "has_battery_sensor": has_battery,
        "power_plugged": power_plugged,
        "on_ups_battery": on_ups_battery,
        "battery_pct": battery_pct,
        "battery_secs_left": secs_left,
        "should_emergency_drain": should_emergency_drain,
        "tier": tier,
        "worker_slots": worker_slots,
        "engine_concurrency": engine_concurrency,
        "node_heap_mb": node_heap_mb,
        "batch_flush_size": batch_flush_size,
        "sampled_at": time.time(),
    }
