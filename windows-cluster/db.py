"""
windows-cluster/db.py
Power-cut-proof SQLite WAL persistence layer for every P2P cluster node.
Enforces PRAGMA journal_mode=WAL and PRAGMA synchronous=FULL on every connection.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from lead_cleaner import clean_lead_record


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def now_epoch() -> float:
    return time.time()


def make_job_id(country: str, state: str, zone: str, category: str) -> str:
    raw = f"{country.upper().strip()}|{state.strip().lower()}|{zone.strip().lower()}|{category.strip().lower()}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D+", "", str(phone or ""))
    if len(digits) > 10:
        return digits[-10:]
    return digits


def make_lead_id(country: str, place_id: str, phone_norm: str, name: str, zone: str) -> str:
    key = place_id.strip() or phone_norm.strip() or f"{name.strip().lower()}::{zone.strip().lower()}"
    raw = f"{country.upper().strip()}|{key}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:20]


class ClusterDB:
    """Thread-safe SQLite WAL database with crash-proof synchronous=FULL commits."""

    def __init__(self, db_path: str | Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = self._open_conn()
        self._init_schema()

    def _open_conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=FULL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        conn.execute("PRAGMA temp_store=MEMORY;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS scrape_jobs (
                    id TEXT PRIMARY KEY,
                    country TEXT NOT NULL,
                    state TEXT NOT NULL,
                    district TEXT NOT NULL DEFAULT '',
                    zone TEXT NOT NULL,
                    lat REAL NOT NULL DEFAULT 0.0,
                    lng REAL NOT NULL DEFAULT 0.0,
                    radius_km REAL NOT NULL DEFAULT 3.0,
                    category TEXT NOT NULL,
                    subcategories_json TEXT NOT NULL DEFAULT '[]',
                    priority INTEGER NOT NULL DEFAULT 100,
                    status TEXT NOT NULL DEFAULT 'pending',
                    assigned_node_id INTEGER,
                    checkpoint_json TEXT NOT NULL DEFAULT '{}',
                    leads_found INTEGER NOT NULL DEFAULT 0,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    last_error TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL,
                    UNIQUE(country, state, zone, category)
                );

                CREATE INDEX IF NOT EXISTS idx_jobs_status_prio
                    ON scrape_jobs(status, priority, updated_at);
                CREATE INDEX IF NOT EXISTS idx_jobs_assigned
                    ON scrape_jobs(assigned_node_id, status);
                CREATE INDEX IF NOT EXISTS idx_jobs_taxonomy
                    ON scrape_jobs(country, state, category, status);
                CREATE INDEX IF NOT EXISTS idx_jobs_updated
                    ON scrape_jobs(updated_at);

                CREATE TABLE IF NOT EXISTS leads (
                    id TEXT PRIMARY KEY,
                    job_id TEXT NOT NULL,
                    country TEXT NOT NULL,
                    state TEXT NOT NULL DEFAULT '',
                    zone TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL DEFAULT '',
                    place_id TEXT NOT NULL DEFAULT '',
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL DEFAULT '',
                    phone_normalized TEXT NOT NULL DEFAULT '',
                    email TEXT NOT NULL DEFAULT '',
                    website TEXT NOT NULL DEFAULT '',
                    address TEXT NOT NULL DEFAULT '',
                    source_engine TEXT NOT NULL DEFAULT '',
                    node_id INTEGER NOT NULL DEFAULT 0,
                    raw_json TEXT NOT NULL DEFAULT '{}',
                    updated_at REAL NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_leads_updated ON leads(updated_at);
                CREATE INDEX IF NOT EXISTS idx_leads_country ON leads(country, state, category);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_dedup_place
                    ON leads(country, place_id) WHERE place_id != '';
                CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_dedup_phone
                    ON leads(country, phone_normalized) WHERE phone_normalized != '';

                CREATE TABLE IF NOT EXISTS cluster_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cluster_peers (
                    node_id INTEGER PRIMARY KEY,
                    node_url TEXT NOT NULL,
                    mac_addr TEXT NOT NULL DEFAULT '',
                    device_class TEXT NOT NULL DEFAULT 'desktop-pc',
                    gpu_name TEXT NOT NULL DEFAULT '',
                    gpu_vendor TEXT NOT NULL DEFAULT 'cpu',
                    capabilities_json TEXT NOT NULL DEFAULT '[]',
                    last_seen_ts REAL NOT NULL,
                    active INTEGER NOT NULL DEFAULT 1
                );

                CREATE TABLE IF NOT EXISTS engine_health (
                    node_id INTEGER NOT NULL,
                    country TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'idle',
                    runs INTEGER NOT NULL DEFAULT 0,
                    leads_total INTEGER NOT NULL DEFAULT 0,
                    failures INTEGER NOT NULL DEFAULT 0,
                    cooldown_until REAL NOT NULL DEFAULT 0.0,
                    last_error TEXT NOT NULL DEFAULT '',
                    avg_ms REAL NOT NULL DEFAULT 0.0,
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (node_id, country, engine)
                );

                CREATE TABLE IF NOT EXISTS llm_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    node_id INTEGER NOT NULL DEFAULT 0,
                    kind TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    directives_json TEXT NOT NULL DEFAULT '{}',
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS discovered_taxonomies (
                    id TEXT PRIMARY KEY,
                    country TEXT NOT NULL,
                    category TEXT NOT NULL,
                    synonyms_json TEXT NOT NULL DEFAULT '[]',
                    source TEXT NOT NULL DEFAULT 'web_llm',
                    seeded INTEGER NOT NULL DEFAULT 0,
                    created_at REAL NOT NULL,
                    UNIQUE(country, category)
                );

                CREATE TABLE IF NOT EXISTS jarvis_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL DEFAULT 'default',
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    meta_json TEXT NOT NULL DEFAULT '{}',
                    created_at REAL NOT NULL
                );
                """
            )
            for col_sql in (
                "ALTER TABLE leads ADD COLUMN vector_indexed INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE leads ADD COLUMN quality_score REAL NOT NULL DEFAULT 0.0",
            ):
                try:
                    self._conn.execute(col_sql)
                except sqlite3.OperationalError:
                    pass
            self._conn.commit()

    def wal_checkpoint(self, mode: str = "PASSIVE") -> None:
        clean_mode = mode if mode in {"PASSIVE", "FULL", "RESTART", "TRUNCATE"} else "PASSIVE"
        with self._lock:
            self._conn.execute(f"PRAGMA wal_checkpoint({clean_mode});")
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            try:
                self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                self._conn.commit()
            finally:
                self._conn.close()

    def get_meta(self, key: str, default: str = "") -> str:
        with self._lock:
            row = self._conn.execute("SELECT value FROM cluster_meta WHERE key = ?", (key,)).fetchone()
            return row["value"] if row else default

    def set_meta(self, key: str, value: str) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO cluster_meta(key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
                """,
                (key, str(value), now_epoch()),
            )
            self._conn.commit()

    def is_cluster_paused(self) -> bool:
        return self.get_meta("cluster_paused", "0") == "1"

    def seed_jobs_bulk(self, jobs: List[Dict[str, Any]]) -> int:
        if not jobs:
            return 0
        ts = now_epoch()
        rows = []
        for j in jobs:
            c = str(j.get("country") or "IN").upper().strip()
            st = str(j.get("state") or c).strip()
            z = str(j.get("zone") or "").strip()
            cat = str(j.get("category") or "").strip()
            if not z or not cat:
                continue
            jid = j.get("id") or make_job_id(c, st, z, cat)
            rows.append(
                (
                    jid,
                    c,
                    st,
                    str(j.get("district") or "").strip(),
                    z,
                    float(j.get("lat") or 0.0),
                    float(j.get("lng") or 0.0),
                    float(j.get("radius_km") or 3.0),
                    cat,
                    json.dumps(j.get("subcategories") or [], ensure_ascii=False),
                    int(j.get("priority") or 100),
                    "pending",
                    None,
                    "{}",
                    0,
                    0,
                    "",
                    ts,
                )
            )
        with self._lock:
            before = self._conn.total_changes
            self._conn.executemany(
                """
                INSERT OR IGNORE INTO scrape_jobs (
                    id, country, state, district, zone, lat, lng, radius_km,
                    category, subcategories_json, priority, status, assigned_node_id,
                    checkpoint_json, leads_found, attempts, last_error, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            self._conn.commit()
            return self._conn.total_changes - before

    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM scrape_jobs WHERE id = ?", (job_id,)).fetchone()
            return dict(row) if row else None

    def get_my_assigned_job(self, node_id: int) -> Optional[Dict[str, Any]]:
        jobs = self.get_my_assigned_jobs(node_id, limit=1)
        return jobs[0] if jobs else None

    def get_my_assigned_jobs(self, node_id: int, limit: int = 4) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT * FROM scrape_jobs
                WHERE assigned_node_id = ? AND status = 'running'
                ORDER BY CASE WHEN country = 'IN' THEN 0 ELSE 1 END ASC, priority ASC, updated_at ASC
                LIMIT ?
                """,
                (node_id, max(1, int(limit))),
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def get_running_jobs(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM scrape_jobs WHERE status = 'running'"
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def assign_job_to_node(self, job_id: str, node_id: int) -> Optional[Dict[str, Any]]:
        ts = now_epoch()
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE scrape_jobs
                SET status = 'running',
                    assigned_node_id = ?,
                    attempts = attempts + 1,
                    updated_at = ?
                WHERE id = ? AND (status = 'pending' OR (status = 'running' AND assigned_node_id = ?))
                """,
                (node_id, ts, job_id, node_id),
            )
            self._conn.commit()
            if cur.rowcount == 0:
                return None
            return self.get_job(job_id)

    def force_accept_assignment(self, job_payload: Dict[str, Any], node_id: int) -> Dict[str, Any]:
        """Called on worker when coordinator assigns a job over P2P."""
        ts = now_epoch()
        jid = str(job_payload["id"])
        with self._lock:
            existing = self.get_job(jid)
            if not existing:
                self._conn.execute(
                    """
                    INSERT INTO scrape_jobs (
                        id, country, state, district, zone, lat, lng, radius_km,
                        category, subcategories_json, priority, status, assigned_node_id,
                        checkpoint_json, leads_found, attempts, last_error, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, '', ?)
                    """,
                    (
                        jid,
                        job_payload["country"],
                        job_payload["state"],
                        job_payload.get("district", ""),
                        job_payload["zone"],
                        float(job_payload.get("lat") or 0.0),
                        float(job_payload.get("lng") or 0.0),
                        float(job_payload.get("radius_km") or 3.0),
                        job_payload["category"],
                        job_payload.get("subcategories_json") or "[]",
                        int(job_payload.get("priority") or 100),
                        node_id,
                        job_payload.get("checkpoint_json") or "{}",
                        int(job_payload.get("leads_found") or 0),
                        int(job_payload.get("attempts") or 1),
                        ts,
                    ),
                )
            else:
                ckpt = existing["checkpoint_json"]
                if int(job_payload.get("leads_found") or 0) > int(existing.get("leads_found") or 0):
                    ckpt = job_payload.get("checkpoint_json") or ckpt
                self._conn.execute(
                    """
                    UPDATE scrape_jobs
                    SET status = 'running',
                        assigned_node_id = ?,
                        checkpoint_json = ?,
                        updated_at = ?
                    WHERE id = ? AND status != 'completed'
                    """,
                    (node_id, ckpt, ts, jid),
                )
            self._conn.commit()
            return self.get_job(jid) or job_payload

    def unlock_stale_jobs(self, dead_node_ids: List[int]) -> List[Dict[str, Any]]:
        if not dead_node_ids:
            return []
        ts = now_epoch()
        placeholders = ",".join("?" for _ in dead_node_ids)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT id FROM scrape_jobs WHERE status = 'running' AND assigned_node_id IN ({placeholders})",
                tuple(dead_node_ids),
            ).fetchall()
            ids = [r["id"] for r in rows]
            if not ids:
                return []
            self._conn.execute(
                f"""
                UPDATE scrape_jobs
                SET status = 'pending',
                    assigned_node_id = NULL,
                    updated_at = ?
                WHERE status = 'running' AND assigned_node_id IN ({placeholders})
                """,
                (ts, *dead_node_ids),
            )
            self._conn.commit()
            id_ph = ",".join("?" for _ in ids)
            updated = self._conn.execute(f"SELECT * FROM scrape_jobs WHERE id IN ({id_ph})", tuple(ids)).fetchall()
            return [dict(r) for r in updated]

    def unlock_jobs_for_node(self, node_id: int) -> List[Dict[str, Any]]:
        return self.unlock_stale_jobs([node_id])

    def pick_next_pending_jobs(self, limit: int = 4) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT * FROM scrape_jobs
                WHERE status = 'pending'
                ORDER BY
                    CASE WHEN country = 'IN' THEN 0 ELSE 1 END ASC,
                    priority ASC,
                    attempts ASC,
                    updated_at ASC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def retry_failed_jobs(self) -> int:
        ts = now_epoch()
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE scrape_jobs
                SET status = 'pending', assigned_node_id = NULL, last_error = '', updated_at = ?
                WHERE status = 'failed'
                """,
                (ts,),
            )
            self._conn.commit()
            return cur.rowcount

    def _prepare_lead_row(self, raw: Dict[str, Any], job: Dict[str, Any], node_id: int, ts: float) -> Optional[Tuple]:
        cleaned = clean_lead_record(
            raw,
            default_country=str(job.get("country") or "IN"),
            default_state=str(job.get("state") or ""),
            default_zone=str(job.get("zone") or ""),
            default_category=str(job.get("category") or ""),
        )
        name = cleaned["name"]
        if not name:
            return None
        country = cleaned["country"]
        place_id = str(cleaned.get("placeId") or cleaned.get("place_id") or "").strip()
        phone = cleaned["phone"]
        phone_norm = cleaned["phone_normalized"]
        lead_id = str(cleaned.get("id") or make_lead_id(country, place_id, phone_norm, name, cleaned["zone"]))
        return (
            lead_id,
            str(cleaned.get("job_id") or job.get("id") or ""),
            country,
            cleaned["state"],
            cleaned["zone"],
            cleaned["category"],
            place_id,
            name,
            phone[:64],
            phone_norm,
            cleaned["email"][:180],
            cleaned["website"][:300],
            cleaned["address"],
            str(cleaned.get("source_engine") or cleaned.get("source") or "bridge")[:64],
            int(cleaned.get("node_id") or node_id),
            json.dumps(cleaned, ensure_ascii=False),
            float(cleaned.get("updated_at") or ts),
        )

    def flush_batch_and_checkpoint(
        self,
        job_id: str,
        node_id: int,
        leads_batch: List[Dict[str, Any]],
        checkpoint_dict: Dict[str, Any],
        mark_status: Optional[str] = None,
        last_error: str = "",
    ) -> Tuple[int, Optional[Dict[str, Any]], List[Dict[str, Any]]]:
        """Atomically persist up to 25 leads + checkpoint_json in ONE SQLite WAL fsync."""
        ts = now_epoch()
        with self._lock:
            job = self.get_job(job_id)
            if not job:
                return 0, None, []

            prepared: List[Tuple] = []
            for raw in leads_batch:
                row = self._prepare_lead_row(raw, job, node_id, ts)
                if row:
                    prepared.append(row)

            inserted_rows: List[Dict[str, Any]] = []
            if prepared:
                for row in prepared:
                    cur = self._conn.execute(
                        """
                        INSERT OR IGNORE INTO leads (
                            id, job_id, country, state, zone, category, place_id, name,
                            phone, phone_normalized, email, website, address, source_engine,
                            node_id, raw_json, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        row,
                    )
                    if cur.rowcount > 0:
                        inserted_rows.append(
                            {
                                "id": row[0],
                                "job_id": row[1],
                                "country": row[2],
                                "state": row[3],
                                "zone": row[4],
                                "category": row[5],
                                "place_id": row[6],
                                "name": row[7],
                                "phone": row[8],
                                "phone_normalized": row[9],
                                "email": row[10],
                                "website": row[11],
                                "address": row[12],
                                "source_engine": row[13],
                                "node_id": row[14],
                                "raw_json": row[15],
                                "updated_at": row[16],
                            }
                        )

            next_leads_found = int(job["leads_found"]) + len(inserted_rows)
            next_status = mark_status or job["status"]
            next_assigned = None if next_status in ("completed", "failed", "pending") else node_id
            ckpt_str = json.dumps(checkpoint_dict or {}, ensure_ascii=False)

            self._conn.execute(
                """
                UPDATE scrape_jobs
                SET checkpoint_json = ?,
                    leads_found = ?,
                    status = ?,
                    assigned_node_id = ?,
                    last_error = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (ckpt_str, next_leads_found, next_status, next_assigned, str(last_error or "")[:300], ts, job_id),
            )
            self._conn.commit()
            return len(inserted_rows), self.get_job(job_id), inserted_rows

    def merge_sync_deltas(self, jobs_delta: List[Dict[str, Any]], leads_delta: List[Dict[str, Any]]) -> Tuple[int, int]:
        """Idempotent merge of peer jobs and leads during P2P push or startup catch-up."""
        merged_jobs = 0
        merged_leads = 0
        with self._lock:
            for j in jobs_delta or []:
                jid = str(j.get("id") or "")
                if not jid:
                    continue
                local = self.get_job(jid)
                remote_ts = float(j.get("updated_at") or 0.0)
                if not local:
                    self._conn.execute(
                        """
                        INSERT OR IGNORE INTO scrape_jobs (
                            id, country, state, district, zone, lat, lng, radius_km,
                            category, subcategories_json, priority, status, assigned_node_id,
                            checkpoint_json, leads_found, attempts, last_error, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            jid,
                            j.get("country", "IN"),
                            j.get("state", ""),
                            j.get("district", ""),
                            j.get("zone", ""),
                            float(j.get("lat") or 0.0),
                            float(j.get("lng") or 0.0),
                            float(j.get("radius_km") or 3.0),
                            j.get("category", ""),
                            j.get("subcategories_json", "[]"),
                            int(j.get("priority") or 100),
                            j.get("status", "pending"),
                            j.get("assigned_node_id"),
                            j.get("checkpoint_json", "{}"),
                            int(j.get("leads_found") or 0),
                            int(j.get("attempts") or 0),
                            j.get("last_error", ""),
                            remote_ts,
                        ),
                    )
                    merged_jobs += 1
                else:
                    local_completed = local["status"] == "completed"
                    remote_completed = j.get("status") == "completed"
                    should_take = (
                        (remote_completed and not local_completed)
                        or (not local_completed and remote_ts > float(local.get("updated_at") or 0.0))
                    )
                    if should_take:
                        remote_leads = int(j.get("leads_found") or 0)
                        local_leads = int(local.get("leads_found") or 0)
                        best_ckpt = (
                            j.get("checkpoint_json", local["checkpoint_json"])
                            if (remote_completed or remote_leads >= local_leads)
                            else local["checkpoint_json"]
                        )
                        self._conn.execute(
                            """
                            UPDATE scrape_jobs
                            SET status = ?,
                                assigned_node_id = ?,
                                checkpoint_json = ?,
                                leads_found = MAX(leads_found, ?),
                                attempts = MAX(attempts, ?),
                                last_error = ?,
                                updated_at = ?
                            WHERE id = ?
                            """,
                            (
                                j.get("status", local["status"]),
                                j.get("assigned_node_id"),
                                best_ckpt,
                                remote_leads,
                                int(j.get("attempts") or 0),
                                j.get("last_error", ""),
                                remote_ts,
                                jid,
                            ),
                        )
                        merged_jobs += 1

            for l in leads_delta or []:
                if not l or not l.get("name"):
                    continue
                cur = self._conn.execute(
                    """
                    INSERT OR IGNORE INTO leads (
                        id, job_id, country, state, zone, category, place_id, name,
                        phone, phone_normalized, email, website, address, source_engine,
                        node_id, raw_json, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(l.get("id") or make_lead_id(
                            str(l.get("country") or "IN"),
                            str(l.get("place_id") or ""),
                            str(l.get("phone_normalized") or ""),
                            str(l.get("name") or ""),
                            str(l.get("zone") or ""),
                        )),
                        str(l.get("job_id") or ""),
                        str(l.get("country") or "IN").upper(),
                        str(l.get("state") or ""),
                        str(l.get("zone") or ""),
                        str(l.get("category") or ""),
                        str(l.get("place_id") or ""),
                        str(l.get("name") or ""),
                        str(l.get("phone") or ""),
                        str(l.get("phone_normalized") or normalize_phone(l.get("phone") or "")),
                        str(l.get("email") or ""),
                        str(l.get("website") or ""),
                        str(l.get("address") or ""),
                        str(l.get("source_engine") or ""),
                        int(l.get("node_id") or 0),
                        str(l.get("raw_json") or "{}"),
                        float(l.get("updated_at") or now_epoch()),
                    ),
                )
                if cur.rowcount > 0:
                    merged_leads += 1
            self._conn.commit()
            return merged_jobs, merged_leads

    def get_deltas_since(self, since: float, limit: int = 1000) -> Dict[str, Any]:
        with self._lock:
            jobs = self._conn.execute(
                "SELECT * FROM scrape_jobs WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (since, limit),
            ).fetchall()
            leads = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (since, limit),
            ).fetchall()
            jobs_list = [dict(r) for r in jobs]
            leads_list = [dict(r) for r in leads]
            max_ts = since
            for row in jobs_list + leads_list:
                max_ts = max(max_ts, float(row.get("updated_at") or 0.0))
            return {"jobs": jobs_list, "leads": leads_list, "latest_ts": max_ts}

    def get_max_updated_at(self) -> float:
        with self._lock:
            j = self._conn.execute("SELECT COALESCE(MAX(updated_at), 0) AS m FROM scrape_jobs").fetchone()["m"]
            l = self._conn.execute("SELECT COALESCE(MAX(updated_at), 0) AS m FROM leads").fetchone()["m"]
            return float(max(j or 0.0, l or 0.0))

    def get_summary(self) -> Dict[str, Any]:
        with self._lock:
            totals_rows = self._conn.execute(
                "SELECT status, COUNT(*) AS cnt FROM scrape_jobs GROUP BY status"
            ).fetchall()
            status_counts = {r["status"]: r["cnt"] for r in totals_rows}
            total_leads = self._conn.execute("SELECT COUNT(*) AS c FROM leads").fetchone()["c"]
            by_country = self._conn.execute(
                """
                SELECT
                    j.country AS country,
                    COUNT(*) AS total_jobs,
                    SUM(CASE WHEN j.status = 'completed' THEN 1 ELSE 0 END) AS completed_jobs,
                    SUM(CASE WHEN j.status = 'running' THEN 1 ELSE 0 END) AS running_jobs,
                    SUM(CASE WHEN j.status = 'pending' THEN 1 ELSE 0 END) AS pending_jobs,
                    SUM(CASE WHEN j.status = 'failed' THEN 1 ELSE 0 END) AS failed_jobs,
                    SUM(j.leads_found) AS job_leads
                FROM scrape_jobs j
                GROUP BY j.country
                ORDER BY MIN(j.priority) ASC, j.country ASC
                """
            ).fetchall()
            recent_jobs = self._conn.execute(
                """
                SELECT id, country, state, zone, category, status, assigned_node_id, checkpoint_json, leads_found, updated_at
                FROM scrape_jobs
                WHERE status IN ('running', 'completed', 'failed')
                ORDER BY updated_at DESC
                LIMIT 25
                """
            ).fetchall()
            taxonomy_tree = self._conn.execute(
                """
                SELECT country, state, category,
                    COUNT(*) AS zones_total,
                    SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS zones_done,
                    SUM(leads_found) AS leads
                FROM scrape_jobs
                GROUP BY country, state, category
                ORDER BY country ASC, zones_done DESC, zones_total DESC
                LIMIT 60
                """
            ).fetchall()
            return {
                "cluster_paused": self.is_cluster_paused(),
                "jobs": {
                    "total": sum(status_counts.values()),
                    "pending": status_counts.get("pending", 0),
                    "running": status_counts.get("running", 0),
                    "completed": status_counts.get("completed", 0),
                    "failed": status_counts.get("failed", 0),
                },
                "total_leads": total_leads,
                "countries": [dict(r) for r in by_country],
                "taxonomy_progress": [dict(r) for r in taxonomy_tree],
                "recent_jobs": [dict(r) for r in recent_jobs],
            }

    def export_leads_csv(self, country: str = "") -> str:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Name", "Country", "State", "Zone", "Category", "Phone", "Email", "Website", "Address", "PlaceId", "Source", "NodeId"])
        with self._lock:
            if country:
                rows = self._conn.execute(
                    "SELECT name,country,state,zone,category,phone,email,website,address,place_id,source_engine,node_id FROM leads WHERE country=? ORDER BY updated_at DESC LIMIT 100000",
                    (country.upper(),),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT name,country,state,zone,category,phone,email,website,address,place_id,source_engine,node_id FROM leads ORDER BY updated_at DESC LIMIT 100000"
                ).fetchall()
            for r in rows:
                writer.writerow(tuple(r))
        return buf.getvalue()

    def upsert_peer(
        self,
        node_id: int,
        node_url: str,
        mac_addr: str = "",
        device_class: str = "desktop-pc",
        gpu_name: str = "",
        gpu_vendor: str = "cpu",
        capabilities: Optional[List[str]] = None,
    ) -> None:
        ts = now_epoch()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO cluster_peers (
                    node_id, node_url, mac_addr, device_class, gpu_name, gpu_vendor, capabilities_json, last_seen_ts, active
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                ON CONFLICT(node_id) DO UPDATE SET
                    node_url = excluded.node_url,
                    mac_addr = CASE WHEN excluded.mac_addr != '' THEN excluded.mac_addr ELSE cluster_peers.mac_addr END,
                    device_class = excluded.device_class,
                    gpu_name = excluded.gpu_name,
                    gpu_vendor = excluded.gpu_vendor,
                    capabilities_json = excluded.capabilities_json,
                    last_seen_ts = excluded.last_seen_ts,
                    active = 1
                """,
                (
                    int(node_id),
                    str(node_url).rstrip("/"),
                    str(mac_addr or ""),
                    str(device_class or "desktop-pc"),
                    str(gpu_name or ""),
                    str(gpu_vendor or "cpu"),
                    json.dumps(capabilities or []),
                    ts,
                ),
            )
            self._conn.commit()

    def list_peers(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM cluster_peers WHERE active = 1 ORDER BY node_id ASC"
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def next_available_node_id(self) -> int:
        with self._lock:
            row = self._conn.execute("SELECT COALESCE(MAX(node_id), 0) AS m FROM cluster_peers").fetchone()
            return max(1, int(row["m"] or 0) + 1)

    def record_engine_status(
        self,
        node_id: int,
        country: str,
        engine: str,
        status: str,
        leads_added: int = 0,
        latency_ms: float = 0.0,
        error_msg: str = "",
        cooldown_sec: float = 0.0,
    ) -> None:
        ts = now_epoch()
        cc = str(country or "IN").upper()
        eng = str(engine or "unknown").strip()
        is_fail = 1 if status in ("failed", "rate_limited") else 0
        cd_until = (ts + float(cooldown_sec)) if cooldown_sec > 0 else 0.0
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO engine_health (
                    node_id, country, engine, status, runs, leads_total, failures, cooldown_until, last_error, avg_ms, updated_at
                ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(node_id, country, engine) DO UPDATE SET
                    status = excluded.status,
                    runs = engine_health.runs + 1,
                    leads_total = engine_health.leads_total + excluded.leads_total,
                    failures = engine_health.failures + ?,
                    cooldown_until = CASE WHEN ? > 0 THEN ? ELSE engine_health.cooldown_until END,
                    last_error = CASE WHEN excluded.last_error != '' THEN excluded.last_error ELSE engine_health.last_error END,
                    avg_ms = CASE WHEN engine_health.runs > 0 THEN ((engine_health.avg_ms * engine_health.runs) + excluded.avg_ms) / (engine_health.runs + 1) ELSE excluded.avg_ms END,
                    updated_at = excluded.updated_at
                """,
                (
                    int(node_id),
                    cc,
                    eng,
                    status,
                    int(leads_added),
                    is_fail,
                    cd_until,
                    str(error_msg or "")[:240],
                    float(latency_ms or 0.0),
                    ts,
                    is_fail,
                    cooldown_sec,
                    cd_until,
                ),
            )
            self._conn.commit()

    def set_engine_cooldown(self, node_id: int, country: str, engine: str, cooldown_sec: float, reason: str = "") -> None:
        ts = now_epoch()
        cd_until = ts + max(0.0, float(cooldown_sec))
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO engine_health (node_id, country, engine, status, runs, leads_total, failures, cooldown_until, last_error, avg_ms, updated_at)
                VALUES (?, ?, ?, 'cooldown', 0, 0, 0, ?, ?, 0.0, ?)
                ON CONFLICT(node_id, country, engine) DO UPDATE SET
                    status = CASE WHEN ? > 0 THEN 'cooldown' ELSE 'idle' END,
                    cooldown_until = ?,
                    last_error = COALESCE(NULLIF(?, ''), engine_health.last_error),
                    updated_at = ?
                """,
                (int(node_id), str(country).upper(), engine, cd_until, reason[:240], ts, cooldown_sec, cd_until, reason[:240], ts),
            )
            self._conn.commit()

    def get_active_cooldown_engines(self, node_id: int, country: str) -> List[str]:
        ts = now_epoch()
        with self._lock:
            rows = self._conn.execute(
                "SELECT engine FROM engine_health WHERE node_id = ? AND country = ? AND cooldown_until > ?",
                (int(node_id), str(country).upper(), ts),
            ).fetchall()
            return [r["engine"] for r in rows]

    def get_engine_matrix(self) -> List[Dict[str, Any]]:
        ts = now_epoch()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT node_id, country, engine, status, runs, leads_total, failures,
                       ROUND(MAX(0, cooldown_until - ?), 1) AS cooldown_left_sec,
                       last_error, ROUND(avg_ms, 0) AS avg_ms, updated_at
                FROM engine_health
                ORDER BY
                    CASE WHEN country = 'IN' THEN 0 ELSE 1 END ASC,
                    country ASC, engine ASC, node_id ASC
                """,
                (ts,),
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def record_llm_event(self, node_id: int, kind: str, summary: str, directives: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO llm_events (node_id, kind, summary, directives_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (int(node_id), str(kind), str(summary)[:500], json.dumps(directives or {}), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM llm_events WHERE id NOT IN (SELECT id FROM llm_events ORDER BY id DESC LIMIT 40)"
            )
            self._conn.commit()

    def get_recent_llm_events(self, limit: int = 12) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM llm_events ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def fetch_unindexed_leads(self, limit: int = 200) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE vector_indexed = 0 ORDER BY updated_at ASC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]


    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def mark_leads_indexed(self, updates: List[Tuple[str, float]]) -> None:
        if not updates:
            return
        with self._lock:
            self._conn.executemany(
                "UPDATE leads SET vector_indexed = 1, quality_score = ? WHERE id = ?",
                [(float(score), lid) for lid, score in updates],
            )
            self._conn.commit()

    def get_vector_stats(self) -> Dict[str, int]:
        with self._lock:
            row = self._conn.execute(
                "SELECT COUNT(*) AS total, SUM(CASE WHEN vector_indexed = 1 THEN 1 ELSE 0 END) AS indexed FROM leads"
            ).fetchone()
            return {"total_leads": int(row["total"] or 0), "vector_indexed": int(row["indexed"] or 0)}

    def fetch_leads_for_training(self, limit: int = 500) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT id, country, state, zone, category, name, phone, email, website, address, source_engine, quality_score
                FROM leads
                WHERE name != '' AND category != ''
                ORDER BY quality_score DESC, updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def fetch_leads_since(self, since: float = 0.0, limit: int = 2000) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE updated_at > ? ORDER BY updated_at ASC LIMIT ?",
                (float(since), int(limit)),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_district_progress(self, country: str = "") -> List[Dict[str, Any]]:
        with self._lock:
            where = "WHERE j.country = ?" if country else ""
            params = (country.upper(),) if country else ()
            rows = self._conn.execute(
                f"""
                SELECT j.country, j.state,
                       CASE WHEN j.district != '' THEN j.district ELSE j.state END AS district,
                       COUNT(DISTINCT j.zone) AS zones_count,
                       COUNT(*) AS total_jobs,
                       SUM(CASE WHEN j.status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                       SUM(j.leads_found) AS actual_leads
                FROM scrape_jobs j
                {where}
                GROUP BY j.country, j.state, district
                ORDER BY CASE WHEN j.country = 'IN' THEN 0 ELSE 1 END ASC, actual_leads DESC, zones_count DESC
                LIMIT 60
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def save_discovered_taxonomy(self, country: str, category: str, synonyms: List[str], source: str = "web_llm", seeded: int = 0) -> None:
        cc = str(country or "IN").upper().strip()
        cat = str(category or "").strip()
        if not cat:
            return
        tid = hashlib.sha1(f"{cc}|{cat.lower()}".encode("utf-8")).hexdigest()[:16]
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO discovered_taxonomies (id, country, category, synonyms_json, source, seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(country, category) DO UPDATE SET
                    synonyms_json = excluded.synonyms_json,
                    seeded = MAX(discovered_taxonomies.seeded, excluded.seeded)
                """,
                (tid, cc, cat, json.dumps(synonyms, ensure_ascii=False), source, int(seeded), now_epoch()),
            )
            self._conn.commit()

    def list_discovered_taxonomies(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM discovered_taxonomies ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def append_jarvis_message(self, role: str, content: str, session_id: str = "default", meta: Optional[Dict[str, Any]] = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO jarvis_messages (session_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, content, json.dumps(meta or {}, ensure_ascii=False), now_epoch()),
            )
            self._conn.execute(
                "DELETE FROM jarvis_messages WHERE id NOT IN (SELECT id FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT 80)",
                (session_id,),
            )
            self._conn.commit()

    def get_jarvis_history(self, session_id: str = "default", limit: int = 24) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT role, content, meta_json, created_at FROM jarvis_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]
