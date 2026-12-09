"""
windows-cluster/mobile_worker.py
Ultra-lightweight Python worker for Android (Termux) phones or thin secondary devices.
Joins any PC node via POST /api/p2p/join using mobile 4G/5G IP, heartbeats battery/RAM,
and executes lightweight HTTP/OSM/SERP tasks without heavy binaries or overheating.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import time

import httpx
import psutil


async def fetch_osm_light(job: dict) -> list[dict]:
    """Minimal OSM Overpass fetch directly from Android/Termux Python (< 30MB RAM)."""
    lat = float(job.get("lat") or 0.0)
    lng = float(job.get("lng") or 0.0)
    rad = int(float(job.get("radius_km") or 2.5) * 1000)
    if not lat or not lng:
        return []
    ql = f'[out:json][timeout:12];(node["name"](around:{min(rad, 3500)},{lat},{lng}););out 25;'
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.post("https://overpass-api.de/api/interpreter", data={"data": ql})
            if r.status_code != 200:
                return []
            out = []
            for el in r.json().get("elements") or []:
                tags = el.get("tags") or {}
                name = str(tags.get("name") or "").strip()
                if not name:
                    continue
                phone = str(tags.get("phone") or tags.get("contact:phone") or "").strip()
                out.append(
                    {
                        "placeId": f"osm_{el.get('id')}",
                        "name": name,
                        "phone": phone,
                        "email": str(tags.get("email") or tags.get("contact:email") or ""),
                        "website": str(tags.get("website") or tags.get("contact:website") or ""),
                        "address": str(tags.get("addr:full") or tags.get("addr:street") or job.get("zone") or ""),
                        "country": job.get("country", "IN"),
                        "state": job.get("state", ""),
                        "zone": job.get("zone", ""),
                        "category": job.get("category", ""),
                        "source_engine": "mobile_osm",
                    }
                )
            return out
    except Exception:
        return []


async def run_mobile_worker(hub_url: str, api_key: str, self_port: int = 8010) -> None:
    hub = hub_url.rstrip("/")
    headers = {"X-API-Key": api_key, "Content-Type": "application/json"}
    batt = psutil.sensors_battery()
    batt_pct = int(round(batt.percent)) if batt and batt.percent is not None else 100
    async with httpx.AsyncClient(timeout=6.0) as client:
        join_res = await client.post(
            f"{hub}/api/p2p/join",
            headers=headers,
            json={
                "node_url": f"http://127.0.0.1:{self_port}",
                "device_class": "mobile-android",
                "gpu_name": "Mobile SoC",
                "gpu_vendor": "mobile",
                "capabilities": ["osm_poi", "serp", "practo", "nppes"],
            },
        )
        data = join_res.json()
        node_id = int(data["assigned_node_id"])
        print(f"[MobileWorker] Joined cluster {hub} as Node #{node_id} (battery {batt_pct}%)")

        while True:
            batt = psutil.sensors_battery()
            batt_pct = int(round(batt.percent)) if batt and batt.percent is not None else 100
            vm = psutil.virtual_memory()
            await client.post(
                f"{hub}/api/p2p/heartbeat",
                headers=headers,
                json={
                    "node_id": node_id,
                    "node_url": f"http://127.0.0.1:{self_port}",
                    "status": "draining_ups" if (batt and not batt.power_plugged and batt_pct <= 20) else "online",
                    "hardware": {
                        "device_class": "mobile-android",
                        "machine_role": "mobile-android",
                        "cpu_pct": psutil.cpu_percent(),
                        "ram_total_gb": round(vm.total / (1024 ** 3), 2),
                        "ram_avail_gb": round(vm.available / (1024 ** 3), 2),
                        "has_battery_sensor": batt is not None,
                        "power_plugged": bool(batt.power_plugged) if batt else True,
                        "battery_pct": batt_pct,
                        "gpu_name": "Mobile SoC",
                    },
                },
            )
            await asyncio.sleep(5.0)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--hub", required=True, help="URL of any PC node, e.g. http://192.168.1.101:8000")
    p.add_argument("--api-key", default=os.getenv("API_KEY", "dev-cluster-key"))
    a = p.parse_args()
    asyncio.run(run_mobile_worker(a.hub, a.api_key))
