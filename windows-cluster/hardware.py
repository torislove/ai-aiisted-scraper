"""
windows-cluster/hardware.py
Direct Windows PC & Laptop hardware profiler (CPU, RAM, Disk, AC vs UPS/Battery).
Automatically adapts scraping concurrency and triggers emergency checkpoint flush on low UPS power.
"""

from __future__ import annotations

import os
import platform
import socket
import time
from typing import Any, Dict

import psutil


def _detect_machine_role(forced_role: str, has_battery: bool) -> str:
    clean = str(forced_role or "auto").strip().lower()
    if clean in ("pc", "desktop", "desktop-pc"):
        return "desktop-pc"
    if clean in ("laptop", "mobile"):
        return "laptop"
    return "laptop" if has_battery else "desktop-pc"


def get_hardware_telemetry(
    forced_role: str = "auto",
    ups_min_battery_pct: int = 25,
) -> Dict[str, Any]:
    vm = psutil.virtual_memory()
    disk_path = os.path.abspath(os.sep)
    disk = psutil.disk_usage(disk_path)
    cpu_pct = psutil.cpu_percent(interval=None)
    cores_logical = psutil.cpu_count(logical=True) or 4
    cores_phys = psutil.cpu_count(logical=False) or max(2, cores_logical // 2)

    batt = None
    try:
        batt = psutil.sensors_battery()
    except Exception:
        batt = None

    has_battery = batt is not None
    role = _detect_machine_role(forced_role, has_battery)
    power_plugged = bool(batt.power_plugged) if batt is not None else True
    battery_pct = int(round(batt.percent)) if batt is not None and batt.percent is not None else 100
    secs_left = int(batt.secsleft) if batt is not None and isinstance(batt.secsleft, (int, float)) and batt.secsleft >= 0 else -1

    total_ram_gb = round(vm.total / (1024 ** 3), 2)
    avail_ram_gb = round(vm.available / (1024 ** 3), 2)
    on_ups_battery = bool(has_battery and not power_plugged)
    should_emergency_drain = bool(on_ups_battery and battery_pct <= int(ups_min_battery_pct))

    # Tune Node bridge heap & engine concurrency safely for each PC's hardware
    if should_emergency_drain:
        tier = "ups_emergency_drain"
        engine_concurrency = 1
        node_heap_mb = 2048
        batch_flush_size = 5
    elif on_ups_battery:
        tier = "ups_battery_saver"
        engine_concurrency = 3
        node_heap_mb = 3072
        batch_flush_size = 10
    elif total_ram_gb >= 15.0 and avail_ram_gb >= 6.0:
        tier = "desktop_16gb_ultra"
        engine_concurrency = min(14, max(8, cores_logical))
        node_heap_mb = 6144
        batch_flush_size = int(os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    elif total_ram_gb >= 7.5 and avail_ram_gb >= 2.5:
        tier = "workstation_8gb_balanced"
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
        "machine_role": role,
        "cpu_cores_logical": cores_logical,
        "cpu_cores_physical": cores_phys,
        "cpu_pct": round(float(cpu_pct), 1),
        "ram_total_gb": total_ram_gb,
        "ram_avail_gb": avail_ram_gb,
        "ram_used_pct": round(float(vm.percent), 1),
        "disk_free_gb": round(disk.free / (1024 ** 3), 1),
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
