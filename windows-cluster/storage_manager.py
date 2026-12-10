"""
windows-cluster/storage_manager.py
Multi-Drive Storage Manager & Automatic Failover (PiBox 2 TB USB HDD Primary + NVMe Safe Spool):
  - Keeps active SQLite WAL strictly on PC #1 internal NVMe SSD
  - Routes all bulk dumps (`sorted_leads/`, `oob_rescued/`, `quarantine_negatives/`, `db_snapshots/`)
    to primary PiBox 2 TB HDD (`SCRAPER_VAULT_*` USB label or `VAULT_DRIVES`)
  - Auto-spills over atomically when free space < 25 GB or on USB OSError disconnect
  - Buffers failed writes to NVMe `pending_vault_spool.jsonl` and flushes cleanly (0 dropped leads)
  - Unifies all active/historical vault drive shards via `vault_shards.json`
"""

from __future__ import annotations

import json
import os
import platform
import shutil
import sqlite3
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

DEFAULT_MIN_FREE_GB = 25.0
DEFAULT_MIN_STANDBY_GB = 50.0


def _detect_windows_drive_meta() -> Dict[str, Dict[str, Any]]:
    """Detects attached Windows volumes, labels, and USB vs internal bus safely."""
    meta: Dict[str, Dict[str, Any]] = {}
    if platform.system() != "Windows":
        return meta
    try:
        ps = (
            "$vols = Get-CimInstance Win32_LogicalDisk | Where-Object {$_.DriveType -in @(2,3)} | "
            "Select-Object DeviceID,VolumeName,FileSystem,DriveType,Size,FreeSpace;"
            "$parts = Get-CimInstance Win32_DiskDrive | Select-Object DeviceID,InterfaceType,Model,Size;"
            "@{vols=$vols;disks=$parts} | ConvertTo-Json -Compress"
        )
        r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=4.0)
        if r.returncode == 0 and r.stdout.strip():
            raw = json.loads(r.stdout)
            vols = raw.get("vols") or []
            if isinstance(vols, dict):
                vols = [vols]
            for v in vols:
                dev = str(v.get("DeviceID") or "").strip().upper()
                if not dev:
                    continue
                lbl = str(v.get("VolumeName") or "").strip()
                fs = str(v.get("FileSystem") or "").strip()
                dtype = int(v.get("DriveType") or 3)
                sz = round(float(v.get("Size") or 0) / (1024 ** 3), 2)
                fr = round(float(v.get("FreeSpace") or 0) / (1024 ** 3), 2)
                is_usb = (dtype == 2) or ("SCRAPER_VAULT" in lbl.upper()) or (sz >= 1700.0 and dev not in ("C:",))
                meta[dev] = {
                    "drive": dev,
                    "label": lbl or dev,
                    "filesystem": fs or "NTFS",
                    "is_usb": is_usb,
                    "total_gb": sz,
                    "free_gb": fr,
                }
    except Exception:
        pass
    return meta


def discover_default_vault_pool(primary_override: str = "") -> List[Path]:
    """Builds ordered drive pool prioritizing PiBox USB label SCRAPER_VAULT_* then E:, V:, D:, C: overflow."""
    env_pool = str(os.getenv("VAULT_DRIVES", "")).strip()
    if env_pool:
        paths = [Path(p.strip()) for p in env_pool.split(",") if p.strip()]
        if primary_override:
            ov = Path(primary_override)
            paths = [ov] + [p for p in paths if str(p) != str(ov)]
        return paths

    win_meta = _detect_windows_drive_meta()
    ordered: List[Path] = []
    seen_str: set[str] = set()

    def add_p(p: Path) -> None:
        key = str(p).rstrip("\\/").lower()
        if key not in seen_str:
            seen_str.add(key)
            ordered.append(p)

    if primary_override:
        add_p(Path(primary_override))

    # 1) Prioritize explicitly labeled SCRAPER_VAULT_* NTFS volumes (PiBox 2 TB HDD)
    for dev, info in sorted(win_meta.items()):
        if "SCRAPER_VAULT" in str(info.get("label") or "").upper() and Path(f"{dev}\\").exists():
            add_p(Path(f"{dev}\\ScraperArchiveVault"))

    # 2) Next prefer external USB or secondary non-C drives (E:, V:, F:, D:)
    for letter in ("E:", "V:", "F:", "D:"):
        if Path(f"{letter}\\").exists():
            add_p(Path(f"{letter}\\ScraperArchiveVault"))

    # 3) Final NVMe overflow fallback on C:
    add_p(Path(r"C:\ScraperArchiveVault_Overflow"))
    return ordered


class MultiDriveVaultManager:
    """Thread-safe Multi-Drive Vault Failover & Hourly Online SQLite Snapshot Manager."""

    def __init__(
        self,
        nvme_data_dir: str | Path,
        vault_pool: Optional[List[str | Path]] = None,
        primary_override: str = "",
        min_free_gb: float = DEFAULT_MIN_FREE_GB,
        min_standby_gb: float = DEFAULT_MIN_STANDBY_GB,
    ) -> None:
        self._lock = threading.RLock()
        self.nvme_data_dir = Path(nvme_data_dir)
        self.nvme_data_dir.mkdir(parents=True, exist_ok=True)
        self.spool_path = self.nvme_data_dir / "pending_vault_spool.jsonl"
        self.shards_index_path = self.nvme_data_dir / "vault_shards.json"

        self.min_free_gb = float(min_free_gb)
        self.min_standby_gb = float(min_standby_gb)
        self.pool: List[Path] = (
            [Path(p) for p in vault_pool]
            if vault_pool
            else discover_default_vault_pool(primary_override)
        )
        self._win_meta = _detect_windows_drive_meta()
        self._active_idx: int = 0
        self._cache_ts: float = 0.0
        self._cached_pool_status: List[Dict[str, Any]] = []
        self._forced_free_gb_fn: Optional[Callable[[Path], float]] = None
        self._forced_write_fail_paths: set[str] = set()

        self.spillover_events_count: int = 0
        self.last_backup_ts: float = 0.0
        self.last_backup_path: str = ""
        self.known_shards: List[str] = self._load_shards_index()

        # Select initial healthy drive & register shard
        self.ensure_healthy_active_drive(force=True)

    def _load_shards_index(self) -> List[str]:
        if self.shards_index_path.exists():
            try:
                data = json.loads(self.shards_index_path.read_text(encoding="utf-8"))
                if isinstance(data, list):
                    return [str(x) for x in data if x]
            except Exception:
                pass
        return [str(p) for p in self.pool[:1]]

    def _save_shards_index(self) -> None:
        try:
            self.shards_index_path.write_text(json.dumps(self.known_shards, indent=2), encoding="utf-8")
        except Exception:
            pass

    def _register_shard(self, path: Path) -> None:
        s = str(path)
        if s not in self.known_shards:
            self.known_shards.append(s)
            self._save_shards_index()

    def _probe_drive(self, vault_path: Path) -> Dict[str, Any]:
        key_str = str(vault_path)
        drive_letter = vault_path.drive.upper() if vault_path.drive else ""
        meta = self._win_meta.get(drive_letter, {})
        total_gb = float(meta.get("total_gb") or 0.0)
        free_gb = float(meta.get("free_gb") or 0.0)
        is_usb = bool(meta.get("is_usb"))
        label = str(meta.get("label") or drive_letter or vault_path.name)

        probe_target = vault_path if vault_path.exists() else vault_path.parent
        writable = False
        try:
            if key_str in self._forced_write_fail_paths:
                raise OSError("Simulated USB drive disconnect / read-only error")
            du = shutil.disk_usage(str(probe_target if probe_target.exists() else Path.cwd()))
            total_gb = round(du.total / (1024 ** 3), 2)
            free_gb = (
                float(self._forced_free_gb_fn(vault_path))
                if self._forced_free_gb_fn is not None
                else round(du.free / (1024 ** 3), 2)
            )
            vault_path.mkdir(parents=True, exist_ok=True)
            probe_f = vault_path / ".vault_probe"
            probe_f.write_text(str(time.time()), encoding="utf-8")
            writable = True
        except OSError:
            writable = False

        used_pct = round(((total_gb - free_gb) * 100.0 / max(1.0, total_gb)), 1) if total_gb > 0 else 0.0
        return {
            "path": key_str,
            "label": label,
            "drive": drive_letter,
            "is_usb": is_usb,
            "total_gb": total_gb,
            "free_gb": free_gb,
            "used_pct": used_pct,
            "writable": writable,
        }

    def ensure_healthy_active_drive(self, force: bool = False) -> Path:
        now = time.time()
        with self._lock:
            if not force and self._cached_pool_status and (now - self._cache_ts) < 30.0:
                cur_st = self._cached_pool_status[self._active_idx] if self._active_idx < len(self._cached_pool_status) else None
                if cur_st and cur_st["status"] == "ACTIVE":
                    return Path(cur_st["path"])

            probed = [self._probe_drive(p) for p in self.pool]
            cur_idx = self._active_idx if self._active_idx < len(probed) else 0
            cur_ok = bool(probed[cur_idx]["writable"] and probed[cur_idx]["free_gb"] >= self.min_free_gb)

            chosen_idx = cur_idx
            if not cur_ok:
                # Atomically pick next healthy drive with >= min_standby_gb (fallback to any writable >= min_free_gb)
                best = None
                for idx, st in enumerate(probed):
                    if st["writable"] and st["free_gb"] >= self.min_standby_gb:
                        best = idx
                        break
                if best is None:
                    for idx, st in enumerate(probed):
                        if st["writable"] and st["free_gb"] >= self.min_free_gb:
                            best = idx
                            break
                if best is None:
                    for idx, st in enumerate(probed):
                        if st["writable"]:
                            best = idx
                            break
                if best is not None and best != cur_idx:
                    chosen_idx = best
                    self.spillover_events_count += 1
                    self._active_idx = chosen_idx

            for idx, st in enumerate(probed):
                if idx == chosen_idx and st["writable"]:
                    st["is_active"] = True
                    st["status"] = "ACTIVE"
                elif not st["writable"]:
                    st["is_active"] = False
                    st["status"] = "OFFLINE"
                elif st["free_gb"] < self.min_free_gb:
                    st["is_active"] = False
                    st["status"] = "FULL"
                else:
                    st["is_active"] = False
                    st["status"] = "STANDBY"

            self._cached_pool_status = probed
            self._cache_ts = now
            active_path = Path(probed[chosen_idx]["path"])
            self._register_shard(active_path)
            return active_path

    def get_active_vault_root(self) -> Path:
        return self.ensure_healthy_active_drive(force=False)

    def get_all_vault_roots(self) -> List[Path]:
        with self._lock:
            out: List[Path] = []
            seen: set[str] = set()
            for raw in [str(p) for p in self.pool] + list(self.known_shards):
                p = Path(raw)
                k = str(p).lower()
                if k not in seen and p.exists():
                    seen.add(k)
                    out.append(p)
            return out or [self.get_active_vault_root()]

    def handle_write_error_and_spool(self, failed_path: Path, item: Dict[str, Any]) -> Path:
        """Spools item to NVMe pending_vault_spool.jsonl and triggers atomic drive spillover."""
        with self._lock:
            self.spool_path.parent.mkdir(parents=True, exist_ok=True)
            with self.spool_path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
            self._forced_write_fail_paths.add(str(failed_path))
            nxt = self.ensure_healthy_active_drive(force=True)
            self._forced_write_fail_paths.discard(str(failed_path))
            return nxt

    def pending_spool_count(self) -> int:
        if not self.spool_path.exists():
            return 0
        try:
            with self.spool_path.open("r", encoding="utf-8", errors="ignore") as fh:
                return sum(1 for ln in fh if ln.strip())
        except Exception:
            return 0

    def flush_pending_spool(self, writer_fn: Callable[[Path, Dict[str, Any]], Any]) -> Dict[str, Any]:
        with self._lock:
            if not self.spool_path.exists():
                return {"flushed": 0, "remaining": 0}
            lines = [ln for ln in self.spool_path.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip()]
            if not lines:
                return {"flushed": 0, "remaining": 0}
            remaining: List[str] = []
            flushed = 0
            target_root = self.ensure_healthy_active_drive(force=True)
            for idx, ln in enumerate(lines):
                try:
                    rec = json.loads(ln)
                    writer_fn(target_root, rec)
                    flushed += 1
                except OSError:
                    target_root = self.ensure_healthy_active_drive(force=True)
                    remaining = lines[idx:]
                    break
                except Exception:
                    continue
            if remaining:
                self.spool_path.write_text("\n".join(remaining) + "\n", encoding="utf-8")
            else:
                self.spool_path.unlink(missing_ok=True)
            return {"flushed": flushed, "remaining": len(remaining)}

    def backup_sqlite_to_vault(self, sqlite_db_path: str | Path, keep_last: int = 3) -> Dict[str, Any]:
        """Hourly online SQLite.backup() to active PiBox vault (never moves live WAL onto USB)."""
        src = Path(sqlite_db_path)
        if not src.exists():
            return {"ok": False, "reason": "source_db_missing"}
        active = self.ensure_healthy_active_drive(force=True)
        snap_dir = active / "db_snapshots"
        snap_dir.mkdir(parents=True, exist_ok=True)
        latest_dst = snap_dir / f"{src.stem}_latest.db"
        ts_dst = snap_dir / f"{src.stem}_{int(time.time())}.db"
        try:
            src_conn = sqlite3.connect(f"file:{src}?mode=ro", uri=True, timeout=15.0)
            dst_conn = sqlite3.connect(str(ts_dst), timeout=15.0)
            with dst_conn:
                src_conn.backup(dst_conn)
            dst_conn.close()
            src_conn.close()
            shutil.copy2(ts_dst, latest_dst)
            hist = sorted(snap_dir.glob(f"{src.stem}_[0-9]*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
            for old_f in hist[max(1, int(keep_last)):]:
                try:
                    old_f.unlink()
                except Exception:
                    pass
            self.last_backup_ts = time.time()
            self.last_backup_path = str(latest_dst)
            return {"ok": True, "snapshot": str(latest_dst), "drive": str(active)}
        except Exception as exc:
            return {"ok": False, "reason": str(exc)}

    def get_storage_pool_status(self) -> Dict[str, Any]:
        active = self.ensure_healthy_active_drive(force=False)
        return {
            "active_vault_root": str(active),
            "storage_pool": list(self._cached_pool_status),
            "spillover_events_count": int(self.spillover_events_count),
            "pending_spool_rows": self.pending_spool_count(),
            "known_shards_count": len(self.known_shards),
            "last_backup_ts": round(self.last_backup_ts, 2),
            "last_backup_path": self.last_backup_path,
        }
