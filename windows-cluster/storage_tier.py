"""
windows-cluster/storage_tier.py
Tiered SSD (Hot SQLite WAL + Vectors) vs Secondary 2 TB HDD (Warm/Cold Vault + JSONL Lake) Manager.
Automatically detects internal NVMe SSDs and any mounted HDD/2TB drive on Windows,
and streams clean deduplicated leads cleanly into Country/State Vault shards without stalling scraping.
"""

from __future__ import annotations

import csv
import json
import os
import platform
import sqlite3
import subprocess
from pathlib import Path
from typing import Any, Dict, List

import psutil

from db import ClusterDB


_DRIVE_CACHE: Dict[str, Any] = {}


def discover_storage_drives(hot_dir: Path, archive_override: str = "") -> Dict[str, Any]:
    global _DRIVE_CACHE
    drives: List[Dict[str, Any]] = []

    if platform.system() == "Windows" and not _DRIVE_CACHE.get("scanned"):
        try:
            ps_script = (
                "$disks = Get-PhysicalDisk | Select-Object DeviceId,MediaType,Size;"
                "$vols = Get-CimInstance Win32_LogicalDisk | Where-Object {$_.DriveType -eq 3} | "
                "Select-Object DeviceID,VolumeName,Size,FreeSpace;"
                "@{disks=$disks;vols=$vols} | ConvertTo-Json -Compress"
            )
            r = subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], capture_output=True, text=True, timeout=3.5)
            if r.returncode == 0 and r.stdout.strip():
                raw = json.loads(r.stdout)
                vols = raw.get("vols") or []
                if isinstance(vols, dict):
                    vols = [vols]
                phys = raw.get("disks") or []
                if isinstance(phys, dict):
                    phys = [phys]
                has_hdd = any(str(d.get("MediaType") or "").upper() == "HDD" for d in phys)
                for idx, v in enumerate(vols):
                    dev = str(v.get("DeviceID") or "").strip()
                    if not dev:
                        continue
                    sz = round(float(v.get("Size") or 0) / (1024 ** 3), 1)
                    fr = round(float(v.get("FreeSpace") or 0) / (1024 ** 3), 1)
                    # Secondary large drives default to HDD/Archive if not C: and HDD present
                    media = "HDD" if (dev != "C:" and (has_hdd or sz >= 900.0)) else "SSD"
                    drives.append({"mount": f"{dev}\\", "label": v.get("VolumeName") or dev, "media": media, "size_gb": sz, "free_gb": fr})
        except Exception:
            pass
        _DRIVE_CACHE["drives"] = drives
        _DRIVE_CACHE["scanned"] = True
    else:
        drives = list(_DRIVE_CACHE.get("drives") or [])

    if not drives:
        for part in psutil.disk_partitions(all=False):
            try:
                u = psutil.disk_usage(part.mountpoint)
                drives.append(
                    {
                        "mount": part.mountpoint,
                        "label": part.device,
                        "media": "SSD" if part.mountpoint.upper().startswith("C:") else "HDD",
                        "size_gb": round(u.total / (1024 ** 3), 1),
                        "free_gb": round(u.free / (1024 ** 3), 1),
                    }
                )
            except Exception:
                continue

    if archive_override:
        cold_path = Path(archive_override)
        cold_media = "OVERRIDE"
    else:
        secondary = [d for d in drives if not d["mount"].upper().startswith("C:") and d["free_gb"] >= 50.0]
        if secondary:
            secondary.sort(key=lambda x: (0 if x["media"] == "HDD" else 1, -x["free_gb"]))
            cold_path = Path(secondary[0]["mount"]) / "ScraperArchiveVault"
            cold_media = secondary[0]["media"]
        else:
            cold_path = hot_dir / "archive_vault"
            cold_media = drives[0]["media"] if drives else "SSD"

    return {
        "hot_dir": str(hot_dir),
        "cold_archive_dir": str(cold_path),
        "cold_media": cold_media,
        "drives": drives,
    }


class TieredStorageManager:
    def __init__(self, db: ClusterDB, hot_dir: str | Path, archive_override: str = ""):
        self.db = db
        self.hot_dir = Path(hot_dir)
        self.archive_override = archive_override
        self.topology = discover_storage_drives(self.hot_dir, archive_override)
        self.cold_dir = Path(self.topology["cold_archive_dir"])
        self.archived_total = 0

    def archive_incremental_to_vault(self, limit: int = 2000) -> Dict[str, Any]:
        last_ts = float(self.db.get_meta("vault_last_archived_ts", "0") or 0.0)
        leads = self.db.fetch_leads_since(last_ts, limit=limit)
        if not leads:
            return {"archived_now": 0, "cold_dir": str(self.cold_dir), **self.get_status()}

        self.cold_dir.mkdir(parents=True, exist_ok=True)
        grouped: Dict[tuple[str, str], List[Dict[str, Any]]] = {}
        max_ts = last_ts
        for l in leads:
            cc = str(l.get("country") or "IN").upper()
            st = re_safe(str(l.get("state") or cc))
            grouped.setdefault((cc, st), []).append(l)
            max_ts = max(max_ts, float(l.get("updated_at") or 0.0))

        lake_file = self.cold_dir / "training_lake" / "leads_master.jsonl"
        lake_file.parent.mkdir(parents=True, exist_ok=True)

        written = 0
        with lake_file.open("a", encoding="utf-8") as lfh:
            for (cc, st), rows in grouped.items():
                shard_db = self.cold_dir / "vault" / cc / f"{st}.db"
                shard_db.parent.mkdir(parents=True, exist_ok=True)
                conn = sqlite3.connect(str(shard_db), timeout=10.0)
                conn.execute("PRAGMA journal_mode=WAL;")
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS vault_leads (
                        id TEXT PRIMARY KEY, country TEXT, state TEXT, zone TEXT, category TEXT,
                        name TEXT, phone TEXT, phone_normalized TEXT, email TEXT, website TEXT,
                        address TEXT, source_engine TEXT, quality_score REAL, updated_at REAL
                    )
                    """
                )
                conn.execute("CREATE INDEX IF NOT EXISTS idx_vault_zone_cat ON vault_leads(zone, category);")
                touched_zones: set[str] = set()
                for r in rows:
                    ex_row = conn.execute("SELECT 1 FROM vault_leads WHERE id = ?", (r["id"],)).fetchone()
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO vault_leads (
                            id, country, state, zone, category, name, phone, phone_normalized,
                            email, website, address, source_engine, quality_score, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            r["id"], r["country"], r["state"], r["zone"], r["category"],
                            r["name"], r["phone"], r["phone_normalized"], r["email"],
                            r["website"], r["address"], r["source_engine"],
                            float(r.get("quality_score") or 0.0), float(r.get("updated_at") or 0.0),
                        ),
                    )
                    zn_raw = str(r.get("zone") or st or "general").strip()
                    touched_zones.add(zn_raw)
                    if not ex_row:
                        written += 1
                        lfh.write(
                            json.dumps(
                                {
                                    "id": r["id"], "country": r["country"], "state": r["state"],
                                    "zone": zn_raw, "category": r["category"], "name": r["name"],
                                    "phone": r["phone"], "email": r["email"], "website": r["website"],
                                    "quality_score": float(r.get("quality_score") or 0.0),
                                },
                                ensure_ascii=False,
                            ) + "\n"
                        )
                conn.commit()
                # Rewrite touched Zone/Category JSONL + Verified Zone CSV cleanly from vault_leads (zero duplicate appends)
                for zn_raw in touched_zones:
                    zn_safe = re_safe(zn_raw)
                    z_rows = conn.execute(
                        "SELECT id, country, state, zone, category, name, phone, email, website, address, source_engine, quality_score FROM vault_leads WHERE zone = ? ORDER BY quality_score DESC, name ASC",
                        (zn_raw,),
                    ).fetchall()
                    by_cat: Dict[str, List[Any]] = {}
                    for zr in z_rows:
                        by_cat.setdefault(str(zr[4] or "general"), []).append(zr)
                    for cat_raw, cat_rows in by_cat.items():
                        cat_safe = re_safe(cat_raw)
                        seg_file = self.cold_dir / "segregated" / cc / st / zn_safe / f"{cat_safe}.jsonl"
                        seg_file.parent.mkdir(parents=True, exist_ok=True)
                        with seg_file.open("w", encoding="utf-8") as sfh:
                            for zr in cat_rows:
                                sfh.write(
                                    json.dumps(
                                        {
                                            "id": zr[0], "name": zr[5], "phone": zr[6], "email": zr[7],
                                            "website": zr[8], "address": zr[9], "zone": zr[3], "state": zr[2],
                                            "category": zr[4], "source_engine": zr[10], "quality_score": float(zr[11] or 0.0),
                                        },
                                        ensure_ascii=False,
                                    ) + "\n"
                                )
                    ver_rows = [zr for zr in z_rows if float(zr[11] or 0.0) >= 45.0]
                    if ver_rows:
                        csv_out = self.cold_dir / "exports" / cc / st / f"{zn_safe}_verified.csv"
                        csv_out.parent.mkdir(parents=True, exist_ok=True)
                        with csv_out.open("w", encoding="utf-8-sig", newline="") as cfh:
                            w = csv.writer(cfh)
                            w.writerow(["Name", "Category", "Phone", "Email", "Website", "Address", "Zone", "State", "Source", "Quality Score"])
                            for zr in ver_rows:
                                w.writerow([zr[5], zr[4], zr[6], zr[7], zr[8], zr[9], zr[3], zr[2], zr[10], zr[11]])
                conn.close()

        self.db.set_meta("vault_last_archived_ts", f"{max_ts:.6f}")
        self.archived_total += written
        return {"archived_now": written, **self.get_status()}

    def get_status(self) -> Dict[str, Any]:
        return {
            **self.topology,
            "vault_archived_total": self.archived_total,
            "last_archived_ts": self.db.get_meta("vault_last_archived_ts", "0"),
        }


def re_safe(name: str) -> str:
    return "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in name.strip())[:64] or "general"
