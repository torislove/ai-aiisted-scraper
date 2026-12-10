"""
windows-cluster/db.py
Power-cut-proof SQLite WAL persistence layer for every P2P cluster node.
Enforces PRAGMA journal_mode=WAL and PRAGMA synchronous=FULL on every connection.
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import os
import re
import sqlite3
import threading
import time
import uuid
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
        self.ops_counters: Dict[str, int] = {
            "golden_merged": 0,
            "oob_routed": 0,
            "quarantined_stubs": 0,
            "work_steals": 0,
            "wal_checkpoints": 0,
        }
        self._hot_cache_limit: int = 100_000
        self._hot_place_ids: set[Tuple[str, str]] = set()
        self._hot_phones: set[Tuple[str, str]] = set()
        self._hot_sigs: set[Tuple[str, str, str]] = set()
        self.last_flush_stats: Dict[str, Any] = {
            "raw": 0,
            "new": 0,
            "merged": 0,
            "oob": 0,
            "oob_zones": [],
            "quarantined": 0,
        }
        self._xray_cache_ts: float = 0.0
        self._xray_cache_data: Optional[Dict[str, Any]] = None
        self._conn = self._open_conn()
        self._init_schema()

    def _open_conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout=15000;")
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=FULL;")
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
                CREATE INDEX IF NOT EXISTS idx_jobs_state_status_prio_zone
                    ON scrape_jobs(state, status, priority, zone);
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
                CREATE INDEX IF NOT EXISTS idx_leads_dedup_country_zone_name
                    ON leads(country, LOWER(zone), LOWER(name));

                CREATE TABLE IF NOT EXISTS cluster_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cluster_locks (
                    lock_name TEXT PRIMARY KEY,
                    owner_node TEXT NOT NULL,
                    acquired_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sync_batch_acks (
                    batch_id TEXT PRIMARY KEY,
                    node_id INTEGER NOT NULL,
                    local_seq INTEGER NOT NULL,
                    acked_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cluster_directives (
                    id TEXT PRIMARY KEY,
                    directive_type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    issued_at REAL NOT NULL,
                    expires_at REAL NOT NULL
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

                CREATE TABLE IF NOT EXISTS geo_universe (
                    id TEXT PRIMARY KEY,
                    country TEXT NOT NULL,
                    state TEXT NOT NULL,
                    district TEXT NOT NULL DEFAULT '',
                    mandal TEXT NOT NULL DEFAULT '',
                    geo_tier TEXT NOT NULL DEFAULT 'zone',
                    villages_covered INTEGER NOT NULL DEFAULT 1,
                    lat REAL NOT NULL DEFAULT 0.0,
                    lng REAL NOT NULL DEFAULT 0.0,
                    radius_km REAL NOT NULL DEFAULT 3.0,
                    UNIQUE(country, state, district, mandal, geo_tier)
                );

                CREATE INDEX IF NOT EXISTS idx_geo_universe_cc ON geo_universe(country, state, geo_tier);

                CREATE TABLE IF NOT EXISTS training_progress (
                    stage_key TEXT PRIMARY KEY,
                    step_order INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    pct REAL NOT NULL DEFAULT 0.0,
                    items_count INTEGER NOT NULL DEFAULT 0,
                    plain_summary TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS taxonomy_tree (
                    id TEXT PRIMARY KEY,
                    umbrella TEXT NOT NULL,
                    sub_umbrella TEXT NOT NULL,
                    sub_category TEXT NOT NULL,
                    synonyms_json TEXT NOT NULL DEFAULT '[]',
                    countries_json TEXT NOT NULL DEFAULT '["IN","US","GB","AU","AE"]',
                    source TEXT NOT NULL DEFAULT 'repo',
                    created_at REAL NOT NULL,
                    UNIQUE(umbrella, sub_umbrella, sub_category)
                );

                CREATE TABLE IF NOT EXISTS online_learning_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    topic TEXT NOT NULL,
                    source_url TEXT NOT NULL DEFAULT '',
                    summary TEXT NOT NULL,
                    items_added INTEGER NOT NULL DEFAULT 0,
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS training_metrics (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    epoch INTEGER NOT NULL,
                    total_epochs INTEGER NOT NULL,
                    loss REAL NOT NULL,
                    val_acc REAL NOT NULL,
                    samples_count INTEGER NOT NULL DEFAULT 0,
                    samples_per_sec REAL NOT NULL DEFAULT 0.0,
                    backend TEXT NOT NULL DEFAULT 'local',
                    note TEXT NOT NULL DEFAULT '',
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS p2p_dialogue (
                    msg_uid TEXT PRIMARY KEY,
                    from_node_id INTEGER NOT NULL,
                    to_node_id INTEGER NOT NULL DEFAULT 0,
                    topic TEXT NOT NULL DEFAULT 'coordination',
                    message TEXT NOT NULL,
                    payload_json TEXT NOT NULL DEFAULT '{}',
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS india_pincodes (
                    pincode TEXT PRIMARY KEY,
                    state TEXT NOT NULL,
                    district TEXT NOT NULL DEFAULT '',
                    taluk TEXT NOT NULL DEFAULT '',
                    lat REAL NOT NULL DEFAULT 0.0,
                    lng REAL NOT NULL DEFAULT 0.0
                );

                CREATE TABLE IF NOT EXISTS state_campaigns (
                    id TEXT PRIMARY KEY,
                    country TEXT NOT NULL,
                    state_name TEXT NOT NULL,
                    wave_order INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL DEFAULT 'pending',
                    mode TEXT NOT NULL DEFAULT 'all_google_plus_wildcard',
                    total_jobs INTEGER NOT NULL DEFAULT 0,
                    completed_jobs INTEGER NOT NULL DEFAULT 0,
                    leads_extracted INTEGER NOT NULL DEFAULT 0,
                    completeness_pct REAL NOT NULL DEFAULT 0.0,
                    updated_at REAL NOT NULL,
                    UNIQUE(country, state_name)
                );
                """
            )
            for col_sql in (
                "ALTER TABLE leads ADD COLUMN vector_indexed INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE leads ADD COLUMN quality_score REAL NOT NULL DEFAULT 0.0",
                "ALTER TABLE leads ADD COLUMN enrich_attempts INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE leads ADD COLUMN last_enriched_at REAL NOT NULL DEFAULT 0.0",
                "ALTER TABLE leads ADD COLUMN enrich_status TEXT NOT NULL DEFAULT 'pending'",
                "ALTER TABLE scrape_jobs ADD COLUMN lease_token TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE scrape_jobs ADD COLUMN lease_expires_at REAL NOT NULL DEFAULT 0.0",
                "ALTER TABLE scrape_jobs ADD COLUMN quadrant_depth INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE scrape_jobs ADD COLUMN parent_job_id TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE scrape_jobs ADD COLUMN quadrant_tag TEXT NOT NULL DEFAULT ''",
            ):
                try:
                    self._conn.execute(col_sql)
                except sqlite3.OperationalError:
                    pass
            try:
                for row_h in self._conn.execute(
                    "SELECT country, place_id, phone_normalized, name, zone FROM leads ORDER BY updated_at DESC LIMIT ?",
                    (self._hot_cache_limit,),
                ).fetchall():
                    cc_h = str(row_h["country"] or "IN")
                    if row_h["place_id"]:
                        self._hot_place_ids.add((cc_h, str(row_h["place_id"])))
                    if row_h["phone_normalized"]:
                        self._hot_phones.add((cc_h, str(row_h["phone_normalized"])))
                    if row_h["name"] and row_h["zone"]:
                        self._hot_sigs.add((cc_h, str(row_h["zone"]).lower(), str(row_h["name"]).lower()))
            except Exception:
                pass
            pin_cnt = int(self._conn.execute("SELECT COUNT(*) FROM india_pincodes").fetchone()[0] or 0)
            if pin_cnt < 1000:
                pin_gz = Path(__file__).resolve().parent / "data" / "india_pincodes_full.csv.gz"
                if pin_gz.exists():
                    rows_to_load: List[Tuple[str, str, str, str, float, float]] = []
                    with gzip.open(pin_gz, "rt", encoding="utf-8", errors="ignore") as gz_f:
                        reader = csv.DictReader(gz_f)
                        for rec in reader:
                            pc = str(rec.get("pincode") or "").strip()
                            if len(pc) == 6 and pc.isdigit():
                                rows_to_load.append(
                                    (
                                        pc,
                                        str(rec.get("state") or "").strip(),
                                        str(rec.get("district") or "").strip(),
                                        str(rec.get("taluk") or "").strip(),
                                        float(rec.get("lat") or 0.0),
                                        float(rec.get("lng") or 0.0),
                                    )
                                )
                    if rows_to_load:
                        self._conn.executemany(
                            "INSERT OR IGNORE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES (?, ?, ?, ?, ?, ?)",
                            rows_to_load,
                        )
            self._conn.execute("INSERT OR REPLACE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES ('508206', 'Telangana', 'Suryapet', 'Kodad', 16.997, 79.967)")
            self._conn.execute("INSERT OR REPLACE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES ('522002', 'Andhra Pradesh', 'Guntur', 'Brodipet', 16.307, 80.435)")
            self._conn.execute("INSERT OR REPLACE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES ('522007', 'Andhra Pradesh', 'Guntur', 'Lakshmipuram', 16.315, 80.428)")
            self._conn.execute("INSERT OR REPLACE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES ('520010', 'Andhra Pradesh', 'NTR Vijayawada', 'Benz Circle', 16.498, 80.654)")
            self._conn.execute("INSERT OR REPLACE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES ('500081', 'Telangana', 'Hyderabad', 'Madhapur', 17.448, 78.391)")
            ts_init = now_epoch()
            self._conn.execute("INSERT OR IGNORE INTO cluster_meta (key, value, updated_at) VALUES ('cluster_epoch', '1', ?)", (ts_init,))
            self._conn.execute("INSERT OR IGNORE INTO cluster_meta (key, value, updated_at) VALUES ('pc_lock_enabled', '0', ?)", (ts_init,))
            self._conn.commit()

    def bulk_upsert_pincodes(self, rows: List[Tuple[str, str, str, str, float, float]]) -> int:
        if not rows:
            return 0
        with self._lock:
            self._conn.executemany(
                "INSERT OR REPLACE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES (?, ?, ?, ?, ?, ?)",
                rows,
            )
            self._conn.commit()
        return len(rows)

    def get_pincode_lookup_dict(self) -> Dict[str, Tuple[str, str, str]]:
        with self._lock:
            rows = self._conn.execute("SELECT pincode, state, district, taluk FROM india_pincodes").fetchall()
            return {r["pincode"]: (r["state"], r["district"], r["taluk"]) for r in rows}

    def query_leads_structured(
        self,
        zone: str = "",
        category: str = "",
        state: str = "",
        has_email: bool = False,
        limit: int = 10,
    ) -> Dict[str, Any]:
        """Exact ground-truth SQLite query used by J.A.R.V.I.S. native tool calling (never guesses digits)."""
        clauses = ["name != ''"]
        params: List[Any] = []
        if zone:
            clauses.append("(LOWER(zone) LIKE LOWER(?) OR LOWER(address) LIKE LOWER(?))")
            params.extend([f"%{zone}%", f"%{zone}%"])
        if category:
            clauses.append("(LOWER(category) LIKE LOWER(?) OR LOWER(name) LIKE LOWER(?))")
            params.extend([f"%{category}%", f"%{category}%"])
        if state:
            clauses.append("LOWER(state) LIKE LOWER(?)")
            params.append(f"%{state}%")
        if has_email:
            clauses.append("email != ''")
        where_sql = "WHERE " + " AND ".join(clauses)
        with self._lock:
            cnt = self._conn.execute(f"SELECT COUNT(*) AS c FROM leads {where_sql}", tuple(params)).fetchone()["c"]
            rows = self._conn.execute(
                f"SELECT name, category, zone, state, phone, email, website, quality_score FROM leads {where_sql} ORDER BY quality_score DESC, updated_at DESC LIMIT ?",
                (*params, max(1, min(int(limit), 25))),
            ).fetchall()
        return {"total_matching": int(cnt), "sample": [dict(r) for r in rows]}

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
                    int(j.get("quadrant_depth") or 0),
                    str(j.get("parent_job_id") or ""),
                    str(j.get("quadrant_tag") or ""),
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
                    checkpoint_json, leads_found, attempts, last_error,
                    quadrant_depth, parent_job_id, quadrant_tag, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

    def upsert_geo_universe_bulk(self, rows: List[Dict[str, Any]]) -> int:
        if not rows:
            return 0
        tuples = []
        for r in rows:
            cc = str(r.get("country") or "IN").upper().strip()
            st = str(r.get("state") or cc).strip()
            dist = str(r.get("district") or "").strip()
            man = str(r.get("mandal") or "").strip()
            tier = str(r.get("geo_tier") or "zone").strip()
            gid = hashlib.sha1(f"{cc}|{st.lower()}|{dist.lower()}|{man.lower()}|{tier}".encode("utf-8")).hexdigest()[:16]
            tuples.append(
                (
                    gid, cc, st, dist, man, tier,
                    int(r.get("villages_covered") or 1),
                    float(r.get("lat") or 0.0),
                    float(r.get("lng") or 0.0),
                    float(r.get("radius_km") or 3.0),
                )
            )
        with self._lock:
            before = self._conn.total_changes
            self._conn.executemany(
                """
                INSERT OR IGNORE INTO geo_universe (
                    id, country, state, district, mandal, geo_tier, villages_covered, lat, lng, radius_km
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                tuples,
            )
            self._conn.commit()
            return self._conn.total_changes - before

    def get_geo_universe_summary(self) -> Dict[str, Any]:
        with self._lock:
            by_cc = self._conn.execute(
                """
                SELECT country,
                       COUNT(DISTINCT state) AS states_count,
                       COUNT(DISTINCT CASE WHEN district != '' THEN district END) AS districts_count,
                       COUNT(*) AS hubs_count,
                       SUM(villages_covered) AS places_covered
                FROM geo_universe
                GROUP BY country
                ORDER BY CASE WHEN country = 'IN' THEN 0 ELSE 1 END ASC, places_covered DESC
                """
            ).fetchall()
            return {
                "countries": [dict(r) for r in by_cc],
                "total_hubs": sum(int(r["hubs_count"]) for r in by_cc),
                "total_places_covered": sum(int(r["places_covered"] or 0) for r in by_cc),
            }

    def fetch_geo_mandals(self, country: str = "IN", state: str = "", limit: int = 200) -> List[Dict[str, Any]]:
        with self._lock:
            if state:
                rows = self._conn.execute(
                    "SELECT * FROM geo_universe WHERE country = ? AND LOWER(state) LIKE ? ORDER BY villages_covered DESC LIMIT ?",
                    (country.upper(), f"%{state.lower()}%", int(limit)),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM geo_universe WHERE country = ? ORDER BY villages_covered DESC LIMIT ?",
                    (country.upper(), int(limit)),
                ).fetchall()
            return [dict(r) for r in rows]

    def set_training_stage(
        self,
        stage_key: str,
        step_order: int,
        title: str,
        status: str,
        pct: float,
        items_count: int,
        plain_summary: str,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO training_progress (
                    stage_key, step_order, title, status, pct, items_count, plain_summary, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(stage_key) DO UPDATE SET
                    step_order = excluded.step_order,
                    title = excluded.title,
                    status = excluded.status,
                    pct = excluded.pct,
                    items_count = excluded.items_count,
                    plain_summary = excluded.plain_summary,
                    updated_at = excluded.updated_at
                """,
                (stage_key, int(step_order), title, status, float(pct), int(items_count), plain_summary[:400], now_epoch()),
            )
            self._conn.commit()

    def get_training_stages(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM training_progress ORDER BY step_order ASC").fetchall()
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

    def clear_jarvis_history(self, session_id: str = "default") -> int:
        with self._lock:
            cur = self._conn.execute("DELETE FROM jarvis_messages WHERE session_id = ?", (session_id,))
            self._conn.commit()
            return int(cur.rowcount or 0)

    def get_recent_completed_jobs(self, limit: int = 5) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT state, district, zone, category, leads_found, assigned_node_id FROM scrape_jobs WHERE status = 'completed' ORDER BY updated_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]








    def assign_job_to_node(self, job_id: str, node_id: int, lease_sec: float = 180.0) -> Optional[Dict[str, Any]]:
        ts = now_epoch()
        lease_tok = uuid.uuid4().hex[:12]
        lease_exp = ts + max(30.0, float(lease_sec))
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE scrape_jobs
                SET status = 'running',
                    assigned_node_id = ?,
                    lease_token = ?,
                    lease_expires_at = ?,
                    attempts = attempts + 1,
                    updated_at = ?
                WHERE id = ? AND (status = 'pending' OR (status = 'running' AND assigned_node_id = ?))
                """,
                (node_id, lease_tok, lease_exp, ts, job_id, node_id),
            )
            self._conn.commit()
            if cur.rowcount == 0:
                return None
            return self.get_job(job_id)

    def force_accept_assignment(self, job_payload: Dict[str, Any], node_id: int) -> Dict[str, Any]:
        """Called on worker when coordinator assigns a job over P2P."""
        ts = now_epoch()
        jid = str(job_payload["id"])
        remote_ts = float(job_payload.get("updated_at") or ts)
        lease_tok = str(job_payload.get("lease_token") or uuid.uuid4().hex[:12])
        lease_exp = float(job_payload.get("lease_expires_at") or (ts + 180.0))
        with self._lock:
            floor_ts = float(self.get_meta("sync_floor_ts", "0") or 0.0)
            if floor_ts > 0.0 and remote_ts < floor_ts:
                return {**job_payload, "status": "ignored_stale"}
            existing = self.get_job(jid)
            if not existing:
                self._conn.execute(
                    """
                    INSERT INTO scrape_jobs (
                        id, country, state, district, zone, lat, lng, radius_km,
                        category, subcategories_json, priority, status, assigned_node_id,
                        checkpoint_json, leads_found, attempts, last_error, lease_token, lease_expires_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, '', ?, ?, ?)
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
                        lease_tok,
                        lease_exp,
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
                        lease_token = ?,
                        lease_expires_at = ?,
                        updated_at = ?
                    WHERE id = ? AND status != 'completed'
                    """,
                    (node_id, ckpt, lease_tok, lease_exp, ts, jid),
                )
            self._conn.commit()
            return self.get_job(jid) or job_payload

    def reap_expired_leases(self, now_ts: Optional[float] = None) -> List[Dict[str, Any]]:
        """Reclaim running jobs whose lease_expires_at elapsed without heartbeat renewal."""
        ts = float(now_ts if now_ts is not None else now_epoch())
        with self._lock:
            rows = self._conn.execute(
                "SELECT id FROM scrape_jobs WHERE status = 'running' AND lease_expires_at > 0.0 AND lease_expires_at < ?",
                (ts,),
            ).fetchall()
            ids = [r["id"] for r in rows]
            if not ids:
                return []
            self._conn.execute(
                """
                UPDATE scrape_jobs
                SET status = 'pending',
                    assigned_node_id = NULL,
                    lease_token = '',
                    lease_expires_at = 0.0,
                    updated_at = ?
                WHERE status = 'running' AND lease_expires_at > 0.0 AND lease_expires_at < ?
                """,
                (ts, ts),
            )
            self._conn.commit()
            id_ph = ",".join("?" for _ in ids)
            updated = self._conn.execute(f"SELECT * FROM scrape_jobs WHERE id IN ({id_ph})", tuple(ids)).fetchall()
            return [dict(r) for r in updated]

    def check_and_record_sync_batch(self, batch_id: str, node_id: int, local_seq: int) -> bool:
        """Returns True if batch is fresh (not already applied); False if duplicate replay."""
        bid = str(batch_id or "").strip()
        if not bid:
            return True
        ts = now_epoch()
        with self._lock:
            seen = self._conn.execute("SELECT 1 FROM sync_batch_acks WHERE batch_id = ?", (bid,)).fetchone()
            if seen:
                return False
            self._conn.execute(
                "INSERT OR IGNORE INTO sync_batch_acks (batch_id, node_id, local_seq, acked_at) VALUES (?, ?, ?, ?)",
                (bid, int(node_id or 0), int(local_seq or 0), ts),
            )
            self._conn.commit()
            return True

    def acquire_cluster_lock(self, lock_name: str, owner_node: str, ttl_sec: float = 120.0) -> bool:
        ts = now_epoch()
        with self._lock:
            for attempt in range(6):
                try:
                    self._conn.execute("DELETE FROM cluster_locks WHERE expires_at < ?", (ts,))
                    row = self._conn.execute("SELECT owner_node FROM cluster_locks WHERE lock_name = ?", (lock_name,)).fetchone()
                    if row and row["owner_node"] != owner_node:
                        self._conn.commit()
                        return False
                    self._conn.execute(
                        "INSERT OR REPLACE INTO cluster_locks (lock_name, owner_node, acquired_at, expires_at) VALUES (?, ?, ?, ?)",
                        (lock_name, owner_node, ts, ts + max(5.0, ttl_sec)),
                    )
                    self._conn.commit()
                    return True
                except sqlite3.OperationalError as exc:
                    if "locked" in str(exc).lower() and attempt < 5:
                        time.sleep(0.08 * (attempt + 1))
                        continue
                    raise
            return False

    def release_cluster_lock(self, lock_name: str, owner_node: str = "") -> None:
        with self._lock:
            for attempt in range(6):
                try:
                    if owner_node:
                        self._conn.execute("DELETE FROM cluster_locks WHERE lock_name = ? AND owner_node = ?", (lock_name, owner_node))
                    else:
                        self._conn.execute("DELETE FROM cluster_locks WHERE lock_name = ?", (lock_name,))
                    self._conn.commit()
                    return
                except sqlite3.OperationalError as exc:
                    if "locked" in str(exc).lower() and attempt < 5:
                        time.sleep(0.08 * (attempt + 1))
                        continue
                    raise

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

    def pick_next_pending_jobs(self, limit: int = 4, state_filter: str = "") -> List[Dict[str, Any]]:
        clean_state = str(state_filter or "").strip()
        with self._lock:
            if clean_state:
                rows = self._conn.execute(
                    """
                    SELECT * FROM scrape_jobs
                    WHERE status = 'pending' AND LOWER(state) = LOWER(?)
                    ORDER BY priority ASC, attempts ASC, updated_at ASC
                    LIMIT ?
                    """,
                    (clean_state, limit),
                ).fetchall()
            else:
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

    def defer_other_states_pending(self, active_state: str, country: str = "IN") -> int:
        clean_state = str(active_state or "").strip()
        if not clean_state:
            return 0
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE scrape_jobs
                SET priority = 900
                WHERE status = 'pending' AND country = ? AND LOWER(state) != LOWER(?) AND priority < 900
                """,
                (country.upper(), clean_state),
            )
            self._conn.commit()
            return int(cur.rowcount or 0)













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
            float(cleaned.get("quality_score") or 0.0),
            json.dumps(cleaned, ensure_ascii=False),
            float(cleaned.get("updated_at") or ts),
        )

    def _find_existing_lead_locked(
        self,
        lead_id: str,
        country: str,
        place_id: str,
        phone_norm: str,
        name: str,
        zone: str,
    ) -> Optional[sqlite3.Row]:
        row = self._conn.execute("SELECT * FROM leads WHERE id = ? LIMIT 1", (lead_id,)).fetchone()
        if row:
            return row
        if place_id:
            row = self._conn.execute(
                "SELECT * FROM leads WHERE country = ? AND place_id = ? LIMIT 1",
                (country, place_id),
            ).fetchone()
            if row:
                return row
        if phone_norm:
            row = self._conn.execute(
                "SELECT * FROM leads WHERE country = ? AND phone_normalized = ? LIMIT 1",
                (country, phone_norm),
            ).fetchone()
            if row:
                return row
        if name and zone:
            row = self._conn.execute(
                "SELECT * FROM leads WHERE country = ? AND LOWER(zone) = LOWER(?) AND LOWER(name) = LOWER(?) LIMIT 1",
                (country, zone, name),
            ).fetchone()
            if row:
                return row
        return None

    def _upsert_golden_lead_locked(self, row_tuple: Tuple) -> Tuple[bool, Optional[Dict[str, Any]]]:
        """
        Strong 3-Key Golden-Merge Deduplication:
        Matches by place_id -> normalized phone -> name+zone. Never duplicates leads;
        merges newly discovered email, website, socials, GPS, pincode & true OOB zone cleanly.
        """
        (
            lead_id, job_id, country, state, zone, category, place_id, name,
            phone, phone_norm, email, website, address, source_engine,
            node_id, qscore, raw_json_str, ts,
        ) = row_tuple
        existing = self._find_existing_lead_locked(lead_id, country, place_id, phone_norm, name, zone)
        if not existing:
            try:
                self._conn.execute(
                    """
                    INSERT INTO leads (
                        id, job_id, country, state, zone, category, place_id, name,
                        phone, phone_normalized, email, website, address, source_engine,
                        node_id, quality_score, raw_json, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    row_tuple,
                )
                self._remember_hot_lead(country, place_id, phone_norm, name, zone)
                return True, {
                    "id": lead_id, "job_id": job_id, "country": country, "state": state, "zone": zone,
                    "category": category, "place_id": place_id, "name": name, "phone": phone,
                    "phone_normalized": phone_norm, "email": email, "website": website, "address": address,
                    "source_engine": source_engine, "node_id": node_id, "quality_score": qscore,
                    "raw_json": raw_json_str, "updated_at": ts,
                }
            except sqlite3.IntegrityError:
                existing = (
                    (self._conn.execute("SELECT * FROM leads WHERE country = ? AND phone_normalized = ? LIMIT 1", (country, phone_norm)).fetchone() if phone_norm else None)
                    or (self._conn.execute("SELECT * FROM leads WHERE country = ? AND place_id = ? LIMIT 1", (country, place_id)).fetchone() if place_id else None)
                    or self._find_existing_lead_locked(lead_id, country, place_id, phone_norm, name, zone)
                )
                if not existing:
                    return False, None

        try:
            old_rj = json.loads(existing["raw_json"] or "{}")
        except Exception:
            old_rj = {}
        try:
            new_rj = json.loads(raw_json_str or "{}")
        except Exception:
            new_rj = {}

        merged_rj = {**old_rj}
        for k, v in new_rj.items():
            if v not in (None, "", [], {}):
                if k in ("emails", "phones", "sources"):
                    prev = merged_rj.get(k) if isinstance(merged_rj.get(k), list) else []
                    merged_rj[k] = list(dict.fromkeys([*prev, *(v if isinstance(v, list) else [v])]))[:12]
                elif not merged_rj.get(k):
                    merged_rj[k] = v

        old_srcs = [s for s in ([existing["source_engine"]] + (old_rj.get("sources") or [])) if s]
        new_srcs = [s for s in ([source_engine] + (new_rj.get("sources") or [])) if s]
        all_srcs = list(dict.fromkeys([*old_srcs, *new_srcs]))[:8]
        merged_rj["sources"] = all_srcs
        merged_rj["sourceCount"] = len(all_srcs)

        best_phone = existing["phone"] or phone
        best_pnorm = existing["phone_normalized"] or phone_norm
        if best_pnorm and best_pnorm != existing["phone_normalized"]:
            owner = self._conn.execute(
                "SELECT id FROM leads WHERE country = ? AND phone_normalized = ? AND id != ? LIMIT 1",
                (country, best_pnorm, existing["id"]),
            ).fetchone()
            if owner:
                best_pnorm = existing["phone_normalized"] or ""

        best_email = existing["email"] or email
        best_web = existing["website"] or website
        best_addr = address if len(address or "") > len(existing["address"] or "") else existing["address"]
        best_pid = existing["place_id"] or place_id
        if best_pid and best_pid != existing["place_id"]:
            owner_p = self._conn.execute(
                "SELECT id FROM leads WHERE country = ? AND place_id = ? AND id != ? LIMIT 1",
                (country, best_pid, existing["id"]),
            ).fetchone()
            if owner_p:
                best_pid = existing["place_id"] or ""

        best_state = state if new_rj.get("routed_to_true_zone") else (existing["state"] or state)
        best_zone = zone if new_rj.get("routed_to_true_zone") else (existing["zone"] or zone)
        best_q = round(max(float(existing["quality_score"] or 0.0), float(qscore or 0.0)), 1)
        merged_rj["quality_score"] = best_q

        try:
            self._conn.execute(
                """
                UPDATE leads
                SET state = ?, zone = ?, place_id = ?, phone = ?, phone_normalized = ?,
                    email = ?, website = ?, address = ?, quality_score = ?, raw_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    best_state, best_zone, best_pid, best_phone[:64], best_pnorm,
                    best_email[:180], best_web[:300], best_addr, best_q,
                    json.dumps(merged_rj, ensure_ascii=False), max(float(existing["updated_at"] or 0.0), float(ts)),
                    existing["id"],
                ),
            )
        except sqlite3.IntegrityError:
            self._conn.execute(
                """
                UPDATE leads
                SET state = ?, zone = ?, phone = ?, email = ?, website = ?, address = ?,
                    quality_score = ?, raw_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    best_state, best_zone, best_phone[:64], best_email[:180], best_web[:300], best_addr,
                    best_q, json.dumps(merged_rj, ensure_ascii=False), max(float(existing["updated_at"] or 0.0), float(ts)),
                    existing["id"],
                ),
            )
        return False, None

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
            batch_merged = 0
            batch_oob = 0
            batch_quarantined = 0
            oob_zones: List[str] = []
            if prepared:
                fast_new_rows: List[Tuple] = []
                for row in prepared:
                    try:
                        rj = json.loads(row[16] or "{}")
                    except Exception:
                        rj = {}
                    if rj.get("routed_to_true_zone"):
                        batch_oob += 1
                        self.ops_counters["oob_routed"] += 1
                        z_oob = str(row[4] or "").strip()
                        if z_oob and z_oob not in oob_zones:
                            oob_zones.append(z_oob)
                    if rj.get("is_genuine") is False:
                        batch_quarantined += 1
                        self.ops_counters["quarantined_stubs"] += 1

                    # In-Memory Hot Pre-Dedup Cache short-circuit (avoids disk read/write on unchanged duplicate hits)
                    c_cc, c_pid, c_pnorm = str(row[2] or "IN"), str(row[6] or ""), str(row[9] or "")
                    c_zone, c_name = str(row[4] or "").lower(), str(row[7] or "").lower()
                    has_rich_patch = bool(row[10] or row[11] or rj.get("routed_to_true_zone"))
                    in_hot = (
                        (c_pid and (c_cc, c_pid) in self._hot_place_ids)
                        or (c_pnorm and (c_cc, c_pnorm) in self._hot_phones)
                        or (not c_pid and not c_pnorm and c_name and c_zone and (c_cc, c_zone, c_name) in self._hot_sigs)
                    )
                    if in_hot and not has_rich_patch:
                        batch_merged += 1
                        self.ops_counters["golden_merged"] += 1
                        continue
                    if not in_hot and c_pid == "" and c_pnorm == "" and c_name and c_zone:
                        created, rec = self._upsert_golden_lead_locked(row)
                        if created and rec:
                            inserted_rows.append(rec)
                        else:
                            batch_merged += 1
                            self.ops_counters["golden_merged"] += 1
                        continue
                    created, rec = self._upsert_golden_lead_locked(row)
                    if created and rec:
                        inserted_rows.append(rec)
                    else:
                        batch_merged += 1
                        self.ops_counters["golden_merged"] += 1
            self.last_flush_stats = {
                "raw": len(prepared),
                "new": len(inserted_rows),
                "merged": batch_merged,
                "oob": batch_oob,
                "oob_zones": oob_zones[:3],
                "quarantined": batch_quarantined,
            }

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
            self.maybe_checkpoint_wal(threshold_mb=64.0)
            return len(inserted_rows), self.get_job(job_id), inserted_rows

    def _remember_hot_lead(self, country: str, place_id: str, phone_norm: str, name: str, zone: str) -> None:
        if len(self._hot_place_ids) >= self._hot_cache_limit:
            self._hot_place_ids.clear()
        if len(self._hot_phones) >= self._hot_cache_limit:
            self._hot_phones.clear()
        if len(self._hot_sigs) >= self._hot_cache_limit:
            self._hot_sigs.clear()
        cc = str(country or "IN")
        if place_id:
            self._hot_place_ids.add((cc, str(place_id)))
        if phone_norm:
            self._hot_phones.add((cc, str(phone_norm)))
        if name and zone:
            self._hot_sigs.add((cc, str(zone).lower(), str(name).lower()))

    def maybe_checkpoint_wal(self, threshold_mb: float = 64.0) -> bool:
        wal_path = Path(str(self.db_path) + "-wal")
        if not wal_path.exists():
            return False
        if (wal_path.stat().st_size / (1024 ** 2)) < float(threshold_mb):
            return False
        with self._lock:
            self._conn.execute("PRAGMA wal_checkpoint(PASSIVE);")
            self.ops_counters["wal_checkpoints"] = int(self.ops_counters.get("wal_checkpoints") or 0) + 1
            return True

    def flush_bulk_leads(
        self,
        leads_batch: List[Dict[str, Any]],
        node_id: int,
        job_id: str = "",
        chunk_size: int = 100,
    ) -> Dict[str, Any]:
        """Batched 50-100 row atomic SQLite transactions with hot in-memory pre-dedup cache."""
        ts = now_epoch()
        stub_job = self.get_job(job_id) if job_id else None
        if not stub_job:
            stub_job = {"id": job_id or "bulk", "country": "IN", "state": "Andhra Pradesh", "zone": "", "category": "General"}
        total_new = 0
        total_merged = 0
        step = max(25, int(chunk_size or 100))
        with self._lock:
            for i in range(0, len(leads_batch), step):
                chunk = leads_batch[i : i + step]
                net_new_tuples: List[Tuple] = []
                for raw in chunk:
                    row = self._prepare_lead_row(raw, stub_job, node_id, ts)
                    if not row:
                        continue
                    c_cc, c_pid, c_pnorm = str(row[2] or "IN"), str(row[6] or ""), str(row[9] or "")
                    c_zone, c_name = str(row[4] or "").lower(), str(row[7] or "").lower()
                    has_rich = bool(row[10] or row[11])
                    in_hot = (
                        (c_pid and (c_cc, c_pid) in self._hot_place_ids)
                        or (c_pnorm and (c_cc, c_pnorm) in self._hot_phones)
                        or (not c_pid and not c_pnorm and c_name and c_zone and (c_cc, c_zone, c_name) in self._hot_sigs)
                    )
                    if in_hot and not has_rich:
                        total_merged += 1
                        self.ops_counters["golden_merged"] += 1
                        continue
                    if not in_hot and not self._find_existing_lead_locked(row[0], c_cc, c_pid, c_pnorm, row[7], row[4]):
                        net_new_tuples.append(row)
                        self._remember_hot_lead(c_cc, c_pid, c_pnorm, row[7], row[4])
                    else:
                        created, _ = self._upsert_golden_lead_locked(row)
                        if created:
                            total_new += 1
                        else:
                            total_merged += 1
                            self.ops_counters["golden_merged"] += 1
                if net_new_tuples:
                    self._conn.executemany(
                        """
                        INSERT OR IGNORE INTO leads (
                            id, job_id, country, state, zone, category, place_id, name,
                            phone, phone_normalized, email, website, address, source_engine,
                            node_id, quality_score, raw_json, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        net_new_tuples,
                    )
                    total_new += len(net_new_tuples)
                self._conn.commit()
            self.maybe_checkpoint_wal(threshold_mb=64.0)
        return {"new": total_new, "merged": total_merged}

    def lease_jobs_batch(
        self,
        node_id: int,
        target_count: int = 5,
        state_filter: str = "",
        lease_ttl: float = 240.0,
    ) -> Tuple[List[Dict[str, Any]], int]:
        """
        Micro-Batch Prefetch Leasing (5-10 jobs/lease) with Soft State Affinity and Dynamic Work-Stealing
        when local state/tier has 0 pending jobs or another state has >3x backlog.
        Returns `(leased_jobs, stolen_count)`.
        """
        want = max(1, min(10, int(target_count or 5)))
        clean_state = str(state_filter or "").strip()
        leased: List[Dict[str, Any]] = []
        stolen = 0
        with self._lock:
            picks = self.pick_next_pending_jobs(limit=want, state_filter=clean_state)
            for j in picks:
                assigned = self.assign_job_to_node(j["id"], node_id, lease_sec=lease_ttl)
                if assigned:
                    leased.append(assigned)
            if len(leased) < want and clean_state:
                rem = want - len(leased)
                steal_rows = self._conn.execute(
                    """
                    SELECT * FROM scrape_jobs
                    WHERE status = 'pending' AND LOWER(state) != LOWER(?)
                    ORDER BY priority ASC, attempts ASC, updated_at ASC
                    LIMIT ?
                    """,
                    (clean_state, rem),
                ).fetchall()
                for r in steal_rows:
                    assigned = self.assign_job_to_node(r["id"], node_id, lease_sec=lease_ttl)
                    if assigned:
                        leased.append(assigned)
                        stolen += 1
                if stolen > 0:
                    self.ops_counters["work_steals"] = int(self.ops_counters.get("work_steals") or 0) + stolen
        return leased, stolen

    def enqueue_quadrant_children(
        self,
        parent_job: Dict[str, Any],
        children_coords: List[Dict[str, Any]],
    ) -> int:
        if not parent_job or not children_coords:
            return 0
        pdepth = int(parent_job.get("quadrant_depth") or 0)
        if pdepth >= 2:
            return 0
        subs = []
        try:
            subs = json.loads(parent_job.get("subcategories_json") or "[]")
        except Exception:
            subs = []
        batch: List[Dict[str, Any]] = []
        for ch in children_coords:
            tag = str(ch.get("quadrant_tag") or "Q")
            z_child = f"{parent_job['zone']} ({tag})"
            batch.append(
                {
                    "id": make_job_id(parent_job["country"], parent_job["state"], z_child, parent_job["category"]),
                    "country": parent_job["country"],
                    "state": parent_job["state"],
                    "district": parent_job.get("district", ""),
                    "zone": z_child,
                    "lat": float(ch["lat"]),
                    "lng": float(ch["lng"]),
                    "radius_km": float(ch["radius_km"]),
                    "category": parent_job["category"],
                    "subcategories": subs,
                    "priority": int(parent_job.get("priority") or 100),
                    "quadrant_depth": int(ch.get("quadrant_depth") or (pdepth + 1)),
                    "parent_job_id": str(parent_job["id"]),
                    "quadrant_tag": tag,
                }
            )
        return self.seed_jobs_bulk(batch)

    def save_cluster_directives(self, directives: List[Dict[str, Any]], ttl_sec: float = 1800.0) -> int:
        ts = now_epoch()
        exp = ts + max(60.0, float(ttl_sec))
        with self._lock:
            self._conn.execute("DELETE FROM cluster_directives WHERE expires_at < ?", (ts,))
            for d in directives:
                did = str(d.get("id") or uuid.uuid4().hex[:12])
                dtype = str(d.get("directive_type") or "GENERAL")
                payload = json.dumps(d.get("payload") or {}, ensure_ascii=False)
                self._conn.execute(
                    "INSERT OR REPLACE INTO cluster_directives (id, directive_type, payload_json, issued_at, expires_at) VALUES (?, ?, ?, ?, ?)",
                    (did, dtype, payload, ts, exp),
                )
            self._conn.commit()
            return len(directives)

    def get_cluster_directives(self, limit: int = 20) -> List[Dict[str, Any]]:
        ts = now_epoch()
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, directive_type, payload_json, issued_at, expires_at FROM cluster_directives WHERE expires_at >= ? ORDER BY issued_at DESC LIMIT ?",
                (ts, limit),
            ).fetchall()
        out: List[Dict[str, Any]] = []
        for r in rows:
            try:
                pl = json.loads(r["payload_json"] or "{}")
            except Exception:
                pl = {}
            out.append({
                "id": r["id"],
                "directive_type": r["directive_type"],
                "payload": pl,
                "issued_at": r["issued_at"],
                "expires_at": r["expires_at"],
            })
        return out

    def apply_escalation_resolution(
        self,
        lead_id: str,
        state: str = "",
        zone: str = "",
        category: str = "",
        is_genuine: bool = True,
    ) -> bool:
        ts = now_epoch()
        with self._lock:
            row = self._conn.execute("SELECT * FROM leads WHERE id = ? LIMIT 1", (lead_id,)).fetchone()
            if not row:
                return False
            try:
                rj = json.loads(row["raw_json"] or "{}")
            except Exception:
                rj = {}
            rj["is_genuine"] = bool(is_genuine)
            rj["escalated_7b_resolved"] = True
            self._conn.execute(
                "UPDATE leads SET state = COALESCE(NULLIF(?, ''), state), zone = COALESCE(NULLIF(?, ''), zone), category = COALESCE(NULLIF(?, ''), category), raw_json = ?, updated_at = ? WHERE id = ?",
                (state, zone, category, json.dumps(rj, ensure_ascii=False), ts, lead_id),
            )
            self._conn.commit()
            return True

    def merge_sync_deltas(
        self,
        jobs_delta: List[Dict[str, Any]],
        leads_delta: List[Dict[str, Any]],
        sender_now: float = 0.0,
    ) -> Tuple[int, int]:
        """Idempotent Golden-Merge of peer jobs and leads during P2P push or startup catch-up."""
        merged_jobs = 0
        merged_leads = 0
        recv_now = now_epoch()
        clock_offset = (recv_now - float(sender_now)) if float(sender_now or 0.0) > 1_000_000_000.0 else 0.0
        with self._lock:
            floor_ts = float(self.get_meta("sync_floor_ts", "0") or 0.0)
            for j in jobs_delta or []:
                jid = str(j.get("id") or "")
                if not jid:
                    continue
                raw_ts = float(j.get("updated_at") or 0.0)
                remote_ts = min(recv_now + 60.0, raw_ts + clock_offset) if (clock_offset and raw_ts > 0.0) else raw_ts
                if floor_ts > 0.0 and remote_ts < floor_ts:
                    continue
                local = self.get_job(jid)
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
                raw_l_ts = float(l.get("updated_at") or 0.0)
                l_ts = min(recv_now + 60.0, (raw_l_ts + clock_offset) if (clock_offset and raw_l_ts > 0.0) else (raw_l_ts or recv_now))
                if floor_ts > 0.0 and l_ts < floor_ts:
                    continue
                q_val = float(l.get("quality_score") or 0.0)
                if 0.0 < q_val <= 1.0:
                    q_val = round(q_val * 100.0, 1)
                row_t = (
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
                    q_val,
                    str(l.get("raw_json") or "{}"),
                    l_ts,
                )
                created, _rec = self._upsert_golden_lead_locked(row_t)
                if created:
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
            floor_ts = float(self.get_meta("sync_floor_ts", "0") or 0.0)
            return {"jobs": jobs_list, "leads": leads_list, "latest_ts": max_ts, "sync_floor_ts": floor_ts}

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
            clean_row = self._conn.execute(
                """
                SELECT
                    SUM(CASE WHEN phone != '' THEN 1 ELSE 0 END) AS with_phone,
                    SUM(CASE WHEN email != '' THEN 1 ELSE 0 END) AS with_email,
                    SUM(CASE WHEN website != '' THEN 1 ELSE 0 END) AS with_website
                FROM leads
                """
            ).fetchone()
            per_pc_rows = self._conn.execute(
                "SELECT COALESCE(node_id, 1) AS nid, COUNT(*) AS cnt FROM leads GROUP BY COALESCE(node_id, 1)"
            ).fetchall()
            per_pc_leads = {str(int(r["nid"] or 1)): int(r["cnt"] or 0) for r in per_pc_rows}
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
                "per_pc_leads": per_pc_leads,
                "clean_data": {
                    "with_phone": int((clean_row["with_phone"] if clean_row else 0) or 0),
                    "with_email": int((clean_row["with_email"] if clean_row else 0) or 0),
                    "with_website": int((clean_row["with_website"] if clean_row else 0) or 0),
                },
                "countries": [dict(r) for r in by_country],
                "taxonomy_progress": [dict(r) for r in taxonomy_tree],
                "recent_jobs": [dict(r) for r in recent_jobs],
            }

    def export_leads_csv(
        self,
        country: str = "",
        state: str = "",
        category: str = "",
        min_quality: float = 0.0,
        verified_only: bool = False,
    ) -> str:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Business Name", "Business Intent", "Subcategory", "Category",
            "Primary Mobile", "Mobile Verified", "WhatsApp Link", "Secondary / STD Phone",
            "Email", "All Emails", "Website", "Instagram", "Facebook", "LinkedIn", "YouTube",
            "Zone / Ward", "District / Area", "Address", "State", "Pincode", "Country",
            "Lat", "Lng", "Rating", "Reviews", "Genuineness Score", "Verified Genuine",
            "Zone Match", "Google Maps Link", "Scrape Source",
        ])
        clauses: List[str] = []
        params: List[Any] = []
        if country:
            clauses.append("country = ?")
            params.append(country.upper())
        if state:
            clauses.append("LOWER(state) = LOWER(?)")
            params.append(state.strip())
        if category:
            clauses.append("LOWER(category) LIKE LOWER(?)")
            params.append(f"%{category.strip()}%")
        if float(min_quality or 0.0) > 0:
            clauses.append("(quality_score >= ? OR (phone != '' AND (email != '' OR website != '')))")
            params.append(float(min_quality))
        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT name,country,state,zone,category,phone,email,website,address,place_id,source_engine,quality_score,raw_json FROM leads {where_sql} ORDER BY updated_at DESC LIMIT 100000",
                tuple(params),
            ).fetchall()
            for r in rows:
                try:
                    rj = json.loads(r["raw_json"] or "{}")
                except Exception:
                    rj = {}
                is_gen = rj.get("is_genuine")
                if verified_only and is_gen is False:
                    continue
                q_val = float(r["quality_score"] or 0.0)
                if 0.0 < q_val <= 1.0:
                    q_val = round(q_val * 100.0, 1)
                phones_list = rj.get("phones") or []
                std_phone = rj.get("landlinePhone") or (", ".join(str(x) for x in phones_list if x and str(x) != r["phone"]))
                all_emails = "; ".join(str(x) for x in (rj.get("emails") or ([r["email"]] if r["email"] else [])) if x)
                maps_url = rj.get("googleMapsUrl") or rj.get("mapsLink") or (f"https://www.google.com/maps/place/?q=place_id:{r['place_id']}" if r["place_id"] else "")
                writer.writerow([
                    r["name"],
                    rj.get("business_intent") or "",
                    rj.get("matchedSubcategory") or rj.get("subcategory") or r["category"],
                    r["category"],
                    r["phone"],
                    "Yes" if r["phone"] else "No",
                    rj.get("whatsappLink") or "",
                    std_phone,
                    r["email"],
                    all_emails,
                    r["website"],
                    rj.get("instagram") or "",
                    rj.get("facebook") or "",
                    rj.get("linkedin") or "",
                    rj.get("youtube") or "",
                    r["zone"],
                    rj.get("district") or rj.get("city") or r["zone"],
                    r["address"],
                    r["state"],
                    rj.get("pincode") or rj.get("postalCode") or "",
                    r["country"],
                    rj.get("lat") or "",
                    rj.get("lng") or "",
                    rj.get("rating") or "",
                    rj.get("reviewsCount") or "",
                    q_val,
                    "Yes" if (is_gen is not False and (r["phone"] or r["website"] or r["email"])) else "Quarantined",
                    "Yes" if rj.get("zone_match_verified", True) else "No",
                    maps_url,
                    r["source_engine"],
                ])
        return buf.getvalue()

    def reprioritize_pending_jobs_by_tier(self) -> Dict[str, int]:
        """
        Reorders ALL pending jobs strictly into Tier 1 Events -> Tier 2 Hospitals -> Tier 3 High-Value -> Tier 4 Wildcards
        and removes German/French duplicate categories queued against IN/US/GB/AU/AE runs.
        """
        from google_categories import classify_category_tier, is_foreign_specialist_noise
        tier_counts = {1: 0, 2: 0, 3: 0, 4: 0}
        removed_foreign = 0
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, country, category, priority FROM scrape_jobs WHERE status = 'pending'"
            ).fetchall()
            for r in rows:
                if is_foreign_specialist_noise(r["category"], r["country"]):
                    self._conn.execute("DELETE FROM scrape_jobs WHERE id = ? AND status = 'pending'", (r["id"],))
                    removed_foreign += 1
                    continue
                tier = classify_category_tier(r["category"])
                tier_counts[tier] += 1
                sub_pri = int(r["priority"] or 1) % 10_000_000
                new_pri = ((tier - 1) * 10_000_000) + sub_pri
                if int(r["priority"] or 0) != new_pri:
                    self._conn.execute("UPDATE scrape_jobs SET priority = ? WHERE id = ?", (new_pri, r["id"]))
            self._conn.commit()
        return {"updated": sum(tier_counts.values()), "removed_foreign_pending": removed_foreign, **{f"tier_{k}": v for k, v in tier_counts.items()}}

    def reclean_and_verify_all_leads(self) -> Dict[str, Any]:
        """Fixes 0-1 vs 0-100 quality scores, repairs zones, and tags genuineness/geofence flags on all live leads."""
        total = genuine = quarantined = zone_fixed = 0
        pin_map = self.get_pincode_lookup_dict()
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, country, state, zone, category, name, phone, email, website, address, source_engine, raw_json FROM leads"
            ).fetchall()
            for r in rows:
                total += 1
                try:
                    rj = json.loads(r["raw_json"] or "{}")
                except Exception:
                    rj = {}
                payload = {
                    **rj,
                    "country": r["country"],
                    "state": r["state"],
                    "zone": r["zone"],
                    "category": r["category"],
                    "name": r["name"],
                    "phone": r["phone"],
                    "email": r["email"],
                    "website": r["website"],
                    "address": r["address"],
                    "source_engine": r["source_engine"],
                }
                cleaned = clean_lead_record(
                    payload,
                    default_country=r["country"] or "IN",
                    default_state=r["state"] or "",
                    default_zone=r["zone"] or "",
                    default_category=r["category"] or "",
                    pincode_lookup=pin_map,
                )
                if cleaned["zone"] != r["zone"]:
                    zone_fixed += 1
                if cleaned.get("is_genuine"):
                    genuine += 1
                else:
                    quarantined += 1
                cleaned.pop("raw_json", None)
                try:
                    self._conn.execute(
                        """
                        UPDATE leads
                        SET state = ?, zone = ?, phone = ?, phone_normalized = ?, email = ?, website = ?,
                            quality_score = ?, raw_json = ?
                        WHERE id = ?
                        """,
                        (
                            cleaned["state"],
                            cleaned["zone"],
                            cleaned["phone"][:64],
                            cleaned["phone_normalized"],
                            cleaned["email"][:180],
                            cleaned["website"][:300],
                            float(cleaned["quality_score"]),
                            json.dumps(cleaned, ensure_ascii=False),
                            r["id"],
                        ),
                    )
                except sqlite3.IntegrityError:
                    # Another lead already holds this normalized phone; keep record cleanly without colliding index
                    self._conn.execute(
                        """
                        UPDATE leads
                        SET state = ?, zone = ?, phone = ?, phone_normalized = '', email = ?, website = ?,
                            quality_score = ?, raw_json = ?
                        WHERE id = ?
                        """,
                        (
                            cleaned["state"],
                            cleaned["zone"],
                            cleaned["phone"][:64],
                            cleaned["email"][:180],
                            cleaned["website"][:300],
                            float(cleaned["quality_score"]),
                            json.dumps(cleaned, ensure_ascii=False),
                            r["id"],
                        ),
                    )
            self._conn.commit()
        return {"ok": True, "total_rescored": total, "verified_genuine": genuine, "quarantined_stubs": quarantined, "zones_repaired": zone_fixed}

    def reset_fresh_workspace(self) -> Dict[str, int]:
        """Wipes stale jobs, mixed leads, and engine counters while preserving AI brain, taxonomies & geo universe."""
        with self._lock:
            del_jobs = self._conn.execute("DELETE FROM scrape_jobs").rowcount or 0
            del_leads = self._conn.execute("DELETE FROM leads").rowcount or 0
            self._conn.execute("DELETE FROM engine_health")
            self._conn.execute("DELETE FROM p2p_dialogue")
            self._conn.execute("DELETE FROM cluster_meta WHERE key LIKE 'state_zone_cursor::%'")
            self._conn.execute(
                "UPDATE state_campaigns SET status = 'pending', total_jobs = 0, completed_jobs = 0, leads_extracted = 0, completeness_pct = 0.0"
            )
            self.set_meta("sync_floor_ts", str(now_epoch() + 1.0))
            next_epoch = int(self.get_meta("cluster_epoch", "1") or 1) + 1
            self.set_meta("cluster_epoch", str(next_epoch))
            self._story_cache_data = None
            self._story_cache_ts = 0.0
            self._xray_cache_data = None
            self._xray_cache_ts = 0.0
            self._conn.commit()
            try:
                self._conn.execute("PRAGMA wal_checkpoint(PASSIVE);")
            except Exception:
                pass
        return {"deleted_jobs": int(del_jobs), "deleted_leads": int(del_leads)}

    def get_recent_structured_leads(
        self,
        limit: int = 30,
        country: str = "",
        category: str = "",
        min_quality: float = 0.0,
        q: str = "",
        has_phone: bool = False,
        has_email: bool = False,
    ) -> List[Dict[str, Any]]:
        clauses = []
        params: List[Any] = []
        if country:
            clauses.append("country = ?")
            params.append(country.upper())
        if category:
            clauses.append("LOWER(category) LIKE LOWER(?)")
            params.append(f"%{category}%")
        if q:
            like = f"%{q.strip()}%"
            clauses.append("(LOWER(name) LIKE LOWER(?) OR LOWER(zone) LIKE LOWER(?) OR LOWER(category) LIKE LOWER(?) OR LOWER(address) LIKE LOWER(?))")
            params.extend([like, like, like, like])
        if has_phone:
            clauses.append("TRIM(COALESCE(phone, '')) != ''")
        if has_email:
            clauses.append("TRIM(COALESCE(email, '')) != ''")
        if float(min_quality or 0.0) > 0:
            clauses.append("(quality_score >= ? OR (phone != '' AND email != ''))")
            params.append(float(min_quality))
        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        params.append(int(limit))
        with self._lock:
            rows = self._conn.execute(
                f"""
                SELECT name, country, state, zone, category, phone, email, website,
                       address, place_id, source_engine,
                       CASE WHEN quality_score > 1.0 THEN quality_score
                            WHEN quality_score > 0.0 THEN ROUND(quality_score * 100.0, 1)
                            ELSE (CASE WHEN phone != '' THEN 45 ELSE 10 END + CASE WHEN email != '' THEN 25 ELSE 0 END + CASE WHEN website != '' THEN 15 ELSE 0 END + CASE WHEN address != '' THEN 10 ELSE 0 END)
                       END AS quality_score,
                       node_id, raw_json, updated_at
                FROM leads {where_sql}
                ORDER BY updated_at DESC LIMIT ?
                """,
                tuple(params),
            ).fetchall()
            return [dict(r) for r in rows]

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













    def fetch_unindexed_leads(self, limit: int = 200) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads WHERE vector_indexed = 0 ORDER BY updated_at ASC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]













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

    def upsert_taxonomy_tree_bulk(self, rows: List[Dict[str, Any]]) -> int:
        if not rows:
            return 0
        ts = now_epoch()
        tuples = []
        for r in rows:
            u = str(r.get("umbrella") or "").strip()
            su = str(r.get("sub_umbrella") or u).strip()
            sc = str(r.get("sub_category") or su).strip()
            if not u or not sc:
                continue
            tid = hashlib.sha1(f"{u.lower()}|{su.lower()}|{sc.lower()}".encode("utf-8")).hexdigest()[:16]
            tuples.append(
                (
                    tid,
                    u,
                    su,
                    sc,
                    json.dumps(r.get("synonyms") or [], ensure_ascii=False),
                    json.dumps(r.get("countries") or ["IN", "US", "GB", "AU", "AE"], ensure_ascii=False),
                    str(r.get("source") or "repo"),
                    ts,
                )
            )
        with self._lock:
            before = self._conn.total_changes
            self._conn.executemany(
                """
                INSERT OR IGNORE INTO taxonomy_tree (
                    id, umbrella, sub_umbrella, sub_category, synonyms_json, countries_json, source, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                tuples,
            )
            self._conn.commit()
            return self._conn.total_changes - before

    def get_structured_taxonomy_tree(self) -> Dict[str, Any]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT umbrella, sub_umbrella, sub_category, synonyms_json, countries_json, source FROM taxonomy_tree ORDER BY CASE WHEN source='internet_learned' THEN 0 ELSE 1 END, umbrella ASC, sub_umbrella ASC, sub_category ASC"
            ).fetchall()
        tree: Dict[str, Dict[str, List[Dict[str, Any]]]] = {}
        for r in rows:
            u = r["umbrella"]
            su = r["sub_umbrella"]
            tree.setdefault(u, {}).setdefault(su, []).append(
                {
                    "sub_category": r["sub_category"],
                    "synonyms": json.loads(r["synonyms_json"] or "[]"),
                    "countries": json.loads(r["countries_json"] or "[]"),
                    "source": r["source"],
                }
            )
        umbrellas = []
        for u, subs in tree.items():
            sub_list = [{"sub_umbrella": su, "items": items} for su, items in subs.items()]
            umbrellas.append(
                {
                    "umbrella": u,
                    "sub_umbrellas_count": len(sub_list),
                    "sub_categories_count": sum(len(x["items"]) for x in sub_list),
                    "sub_umbrellas": sub_list,
                }
            )
        return {
            "umbrellas_count": len(umbrellas),
            "sub_umbrellas_count": sum(u["sub_umbrellas_count"] for u in umbrellas),
            "sub_categories_count": len(rows),
            "umbrellas": umbrellas,
        }

    def record_online_learning(self, topic: str, summary: str, source_url: str = "", items_added: int = 0) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO online_learning_log (topic, source_url, summary, items_added, created_at) VALUES (?, ?, ?, ?, ?)",
                (topic[:120], source_url[:240], summary[:450], int(items_added), now_epoch()),
            )
            self._conn.execute("DELETE FROM online_learning_log WHERE id NOT IN (SELECT id FROM online_learning_log ORDER BY id DESC LIMIT 40)")
            self._conn.commit()

    def get_online_learnings(self, limit: int = 12) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM online_learning_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [dict(r) for r in rows]

    def record_training_metric(
        self,
        epoch: int,
        total_epochs: int,
        loss: float,
        val_acc: float,
        samples_count: int,
        samples_per_sec: float,
        backend: str,
        note: str = "",
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO training_metrics (epoch, total_epochs, loss, val_acc, samples_count, samples_per_sec, backend, note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (int(epoch), int(total_epochs), float(loss), float(val_acc), int(samples_count), float(samples_per_sec), backend, note[:240], now_epoch()),
            )
            self._conn.execute("DELETE FROM training_metrics WHERE id NOT IN (SELECT id FROM training_metrics ORDER BY id DESC LIMIT 60)")
            self._conn.commit()

    def get_training_metrics(self, limit: int = 20) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM training_metrics ORDER BY id ASC").fetchall()
            return [dict(r) for r in rows[-limit:]]

    def record_p2p_dialogue(
        self,
        from_node_id: int,
        to_node_id: int,
        topic: str,
        message: str,
        payload: Optional[Dict[str, Any]] = None,
        msg_uid: Optional[str] = None,
        created_at: Optional[float] = None,
    ) -> Dict[str, Any]:
        ts = float(created_at or now_epoch())
        uid = str(msg_uid or f"n{int(from_node_id)}_{int(ts * 1000)}_{hashlib.sha1(message.encode('utf-8')).hexdigest()[:8]}")
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO p2p_dialogue (msg_uid, from_node_id, to_node_id, topic, message, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(msg_uid) DO NOTHING
                """,
                (uid, int(from_node_id), int(to_node_id), str(topic)[:60], str(message)[:420], json.dumps(payload or {}), ts),
            )
            self._conn.execute(
                "DELETE FROM p2p_dialogue WHERE msg_uid NOT IN (SELECT msg_uid FROM p2p_dialogue ORDER BY created_at DESC LIMIT 80)"
            )
            self._conn.commit()
        return {
            "msg_uid": uid,
            "from_node_id": int(from_node_id),
            "to_node_id": int(to_node_id),
            "topic": str(topic)[:60],
            "message": str(message)[:420],
            "payload": payload or {},
            "created_at": ts,
        }

    def get_p2p_dialogue(self, limit: int = 25, since: float = 0.0) -> List[Dict[str, Any]]:
        with self._lock:
            if since > 0:
                rows = self._conn.execute(
                    "SELECT * FROM p2p_dialogue WHERE created_at > ? ORDER BY created_at ASC LIMIT ?",
                    (float(since), limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM p2p_dialogue ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
                rows = list(reversed(rows))
            return [dict(r) for r in rows]

    def upsert_state_campaigns(self, rows: List[Dict[str, Any]]) -> None:
        if not rows:
            return
        ts = now_epoch()
        with self._lock:
            for r in rows:
                cid = f"{r['country'].upper()}::{r['state_name']}"
                self._conn.execute(
                    """
                    INSERT INTO state_campaigns (id, country, state_name, wave_order, status, mode, total_jobs, completed_jobs, leads_extracted, completeness_pct, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        wave_order=excluded.wave_order,
                        updated_at=excluded.updated_at
                    """,
                    (
                        cid,
                        r["country"].upper(),
                        r["state_name"],
                        int(r.get("wave_order") or 1),
                        str(r.get("status") or "pending"),
                        str(r.get("mode") or "all_google_plus_wildcard"),
                        int(r.get("total_jobs") or 0),
                        int(r.get("completed_jobs") or 0),
                        int(r.get("leads_extracted") or 0),
                        float(r.get("completeness_pct") or 0.0),
                        ts,
                    ),
                )
            self._conn.commit()

    def update_state_campaign_progress(
        self,
        country: str,
        state_name: str,
        status: Optional[str] = None,
        total_jobs: Optional[int] = None,
        completed_jobs: Optional[int] = None,
        leads_extracted: Optional[int] = None,
        completeness_pct: Optional[float] = None,
    ) -> None:
        cid = f"{country.upper()}::{state_name}"
        ts = now_epoch()
        with self._lock:
            cur = self._conn.execute("SELECT * FROM state_campaigns WHERE id = ?", (cid,)).fetchone()
            if not cur:
                return
            self._conn.execute(
                """
                UPDATE state_campaigns
                SET status = COALESCE(?, status),
                    total_jobs = COALESCE(?, total_jobs),
                    completed_jobs = COALESCE(?, completed_jobs),
                    leads_extracted = COALESCE(?, leads_extracted),
                    completeness_pct = COALESCE(?, completeness_pct),
                    updated_at = ?
                WHERE id = ?
                """,
                (status, total_jobs, completed_jobs, leads_extracted, completeness_pct, ts, cid),
            )
            self._conn.commit()

    def get_state_campaigns(self, country: str = "IN") -> List[Dict[str, Any]]:
        cc = str(country or "IN").upper()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT sc.*,
                       COALESCE(j.tot, sc.total_jobs) AS live_total_jobs,
                       COALESCE(j.done, sc.completed_jobs) AS live_completed_jobs,
                       COALESCE(j.run, 0) AS live_running_jobs,
                       COALESCE(j.pend, 0) AS live_pending_jobs,
                       COALESCE(j.leads, sc.leads_extracted) AS live_leads
                FROM state_campaigns sc
                LEFT JOIN (
                    SELECT country, state,
                           COUNT(*) AS tot,
                           SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS done,
                           SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) AS run,
                           SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pend,
                           SUM(leads_found) AS leads
                    FROM scrape_jobs
                    GROUP BY country, state
                ) j ON j.country = sc.country AND LOWER(j.state) = LOWER(sc.state_name)
                WHERE sc.country = ?
                ORDER BY
                    CASE sc.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
                    sc.wave_order ASC
                """,
                (cc,),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                tot = int(d.get("live_total_jobs") or 0)
                done = int(d.get("live_completed_jobs") or 0)
                d["completeness_pct"] = round((done * 100.0 / tot), 1) if tot > 0 else float(d.get("completeness_pct") or 0.0)
                out.append(d)
            return out

    def get_leads_needing_email_enrichment(self, limit: int = 12) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT id, name, website, email, facebook, instagram, zone, state, enrich_attempts, last_enriched_at
                FROM leads
                WHERE TRIM(COALESCE(website, '')) != ''
                  AND TRIM(COALESCE(email, '')) = ''
                  AND COALESCE(enrich_attempts, 0) < 2
                ORDER BY quality_score DESC, updated_at DESC
                LIMIT ?
                """,
                (max(1, min(50, int(limit or 12))),),
            ).fetchall()
            return [dict(r) for r in rows]

    def mark_lead_enrich_result(
        self,
        lead_id: str,
        email: str = "",
        facebook: str = "",
        instagram: str = "",
    ) -> None:
        ts = now_epoch()
        with self._lock:
            row = self._conn.execute(
                "SELECT email, facebook, instagram, quality_score FROM leads WHERE id=?",
                (str(lead_id),),
            ).fetchone()
            if not row:
                return
            final_email = str(row["email"] or "").strip() or str(email or "").strip()
            final_fb = str(row["facebook"] or "").strip() or str(facebook or "").strip()
            final_ig = str(row["instagram"] or "").strip() or str(instagram or "").strip()
            q = float(row["quality_score"] or 0.0)
            if final_email and not str(row["email"] or "").strip():
                q = min(100.0, q + 10.0)
            self._conn.execute(
                """
                UPDATE leads
                SET email=?, facebook=?, instagram=?, quality_score=?,
                    enrich_attempts = COALESCE(enrich_attempts, 0) + 1,
                    last_enriched_at = ?,
                    updated_at = ?
                WHERE id=?
                """,
                (final_email, final_fb, final_ig, q, ts, ts, str(lead_id)),
            )
            self._conn.commit()

    def get_natural_zone_story(self, ttl_sec: float = 15.0) -> Dict[str, Any]:
        """Cached 15s natural-language cluster zone & tier progress digest (bounded top-5 completed + next-5 queued)."""
        now_ts = time.time()
        cached = getattr(self, "_story_cache_data", None)
        cached_ts = float(getattr(self, "_story_cache_ts", 0.0) or 0.0)
        if cached is not None and (now_ts - cached_ts) < max(1.0, float(ttl_sec)):
            return cached

        with self._lock:
            totals_row = self._conn.execute(
                """
                SELECT
                    COUNT(*) AS total_jobs,
                    SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                    SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) AS running_jobs,
                    SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending_jobs,
                    SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed_jobs
                FROM scrape_jobs
                """
            ).fetchone()
            total_leads = int(self._conn.execute("SELECT COUNT(*) FROM leads").fetchone()[0] or 0)
            running_rows = self._conn.execute(
                """
                SELECT state, district, zone, category, priority, assigned_node_id, leads_found
                FROM scrape_jobs
                WHERE status='running'
                ORDER BY assigned_node_id ASC, priority ASC, updated_at DESC
                LIMIT 12
                """
            ).fetchall()
            completed_zones_rows = self._conn.execute(
                """
                SELECT state, district, zone,
                       SUM(leads_found) AS leads_found,
                       COUNT(*) AS jobs_done,
                       MAX(updated_at) AS last_at
                FROM scrape_jobs
                WHERE status='completed'
                GROUP BY state, district, zone
                ORDER BY last_at DESC
                LIMIT 5
                """
            ).fetchall()
            queued_zones_rows = self._conn.execute(
                """
                SELECT state, district, zone,
                       MIN(priority) AS min_prio,
                       COUNT(*) AS jobs_pending
                FROM scrape_jobs
                WHERE status='pending'
                GROUP BY state, district, zone
                ORDER BY min_prio ASC, zone ASC
                LIMIT 5
                """
            ).fetchall()
            tier_rows = self._conn.execute(
                """
                SELECT
                    CASE
                        WHEN priority < 10000000 THEN 'Tier 1: Events & Weddings'
                        WHEN priority < 20000000 THEN 'Tier 2: Hospitals & Healthcare'
                        WHEN priority < 30000000 THEN 'Tier 3: High-Value B2B & Services'
                        ELSE 'Tier 4: General Commercial'
                    END AS tier_label,
                    MIN(priority) AS min_prio,
                    COUNT(*) AS total_jobs,
                    SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed_jobs,
                    SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending_jobs,
                    SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) AS running_jobs
                FROM scrape_jobs
                GROUP BY tier_label
                ORDER BY min_prio ASC
                """
            ).fetchall()

        totals = {
            "total_jobs": int(totals_row["total_jobs"] or 0),
            "completed_jobs": int(totals_row["completed_jobs"] or 0),
            "running_jobs": int(totals_row["running_jobs"] or 0),
            "pending_jobs": int(totals_row["pending_jobs"] or 0),
            "failed_jobs": int(totals_row["failed_jobs"] or 0),
            "total_leads": total_leads,
        }
        active_workers = [dict(r) for r in running_rows]
        top_completed = [dict(r) for r in completed_zones_rows]
        next_queued = [dict(r) for r in queued_zones_rows]
        tiers = [dict(r) for r in tier_rows]

        active_parts = [f"PC #{r.get('assigned_node_id') or '?'} on {r.get('zone')} ({r.get('category')})" for r in active_workers[:4]]
        done_parts = [f"{r.get('zone')} ({int(r.get('leads_found') or 0)} leads)" for r in top_completed[:5]]
        next_parts = [str(r.get("zone") or "") for r in next_queued[:5] if r.get("zone")]

        story_lines = [
            f"Cluster currently holds {totals['total_leads']:,} verified leads across {totals['completed_jobs']:,} completed and {totals['pending_jobs']:,} queued jobs."
        ]
        if active_parts:
            story_lines.append("Active workers: " + "; ".join(active_parts) + ".")
        else:
            story_lines.append("No active scraping worker is mid-job right now.")
        if done_parts:
            story_lines.append("Recently completed zones: " + ", ".join(done_parts) + ".")
        if next_parts:
            story_lines.append("Next queued zones: " + ", ".join(next_parts) + ".")

        result = {
            "ok": True,
            "cached_at": now_ts,
            "ttl_sec": ttl_sec,
            "totals": totals,
            "active_workers": active_workers,
            "top_completed_zones": top_completed,
            "next_queued_zones": next_queued,
            "tiers": tiers,
            "story_text": " ".join(story_lines),
        }
        self._story_cache_data = result
        self._story_cache_ts = now_ts
        return result

    def get_ops_xray_stats(self, ttl_sec: float = 5.0) -> Dict[str, Any]:
        """Cached 5s-TTL real SQLite queue, dedup/quality, and WAL health telemetry."""
        now_ts = time.time()
        if self._xray_cache_data and (now_ts - self._xray_cache_ts) < ttl_sec:
            return self._xray_cache_data

        with self._lock:
            tier_rows = self._conn.execute(
                """
                SELECT
                    CASE
                        WHEN priority < 10000000 THEN 1
                        WHEN priority < 20000000 THEN 2
                        WHEN priority < 30000000 THEN 3
                        ELSE 4
                    END AS tier,
                    SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
                    SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) AS running,
                    SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed,
                    SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
                    COALESCE(SUM(leads_found), 0) AS leads
                FROM scrape_jobs
                GROUP BY tier
                ORDER BY tier ASC
                """
            ).fetchall()
            q_row = self._conn.execute(
                """
                SELECT
                    COUNT(*) AS total_leads,
                    SUM(CASE WHEN quality_score >= 45 THEN 1 ELSE 0 END) AS verified_genuine,
                    SUM(CASE WHEN quality_score < 25 THEN 1 ELSE 0 END) AS low_quality_stubs,
                    SUM(CASE WHEN phone != '' THEN 1 ELSE 0 END) AS with_phone,
                    SUM(CASE WHEN email != '' THEN 1 ELSE 0 END) AS with_email,
                    SUM(CASE WHEN website != '' THEN 1 ELSE 0 END) AS with_website,
                    SUM(CASE WHEN COALESCE(enrich_status, 'pending') = 'done' THEN 1 ELSE 0 END) AS emails_enriched_done,
                    SUM(CASE WHEN COALESCE(enrich_status, 'pending') = 'failed' OR (COALESCE(enrich_attempts, 0) >= 2 AND email = '') THEN 1 ELSE 0 END) AS enrich_skipped_max
                FROM leads
                """
            ).fetchone()

        tier_labels = {
            1: "Events & Weddings",
            2: "Hospitals & Clinics",
            3: "Commercial B2B",
            4: "Extended Directory",
        }
        by_t = {int(r["tier"]): dict(r) for r in tier_rows}
        tiers = []
        for t in (1, 2, 3, 4):
            row = by_t.get(t, {})
            tiers.append(
                {
                    "tier": t,
                    "label": tier_labels[t],
                    "pending": int(row.get("pending") or 0),
                    "running": int(row.get("running") or 0),
                    "completed": int(row.get("completed") or 0),
                    "failed": int(row.get("failed") or 0),
                    "leads": int(row.get("leads") or 0),
                }
            )

        db_bytes = self.db_path.stat().st_size if self.db_path.exists() else 0
        wal_path = Path(str(self.db_path) + "-wal")
        wal_bytes = wal_path.stat().st_size if wal_path.exists() else 0

        result = {
            "cached_at": now_ts,
            "tiers": tiers,
            "quality_counters": {
                "total_leads": int((q_row["total_leads"] if q_row else 0) or 0),
                "verified_genuine": int((q_row["verified_genuine"] if q_row else 0) or 0),
                "quarantined_stubs": max(
                    int((q_row["low_quality_stubs"] if q_row else 0) or 0),
                    int(self.ops_counters.get("quarantined_stubs") or 0),
                ),
                "golden_merged": int(self.ops_counters.get("golden_merged") or 0),
                "oob_routed": int(self.ops_counters.get("oob_routed") or 0),
                "with_phone": int((q_row["with_phone"] if q_row else 0) or 0),
                "with_email": int((q_row["with_email"] if q_row else 0) or 0),
                "with_website": int((q_row["with_website"] if q_row else 0) or 0),
                "emails_enriched": int((q_row["emails_enriched_done"] if q_row else 0) or 0),
                "emails_skipped_max_attempts": int((q_row["enrich_skipped_max"] if q_row else 0) or 0),
                "work_steals_count": int(self.ops_counters.get("work_steals") or 0),
                "wal_checkpoints_count": int(self.ops_counters.get("wal_checkpoints") or 0),
                "hot_cache_size": len(self._hot_place_ids) + len(self._hot_phones),
            },
            "wal_info": {
                "db_mb": round(db_bytes / (1024 ** 2), 2),
                "wal_mb": round(wal_bytes / (1024 ** 2), 2),
                "total_mb": round((db_bytes + wal_bytes) / (1024 ** 2), 2),
            },
        }
        self._xray_cache_data = result
        self._xray_cache_ts = now_ts
        return result

    def get_pin_coverage_gaps(self, min_leads: int = 3, limit: int = 100) -> Dict[str, Any]:
        """O(N) Layer 3 PIN-Code Gap Audit across the full offline India Post 6-digit directory."""
        import re as _re
        pin_re = _re.compile(r"\b([1-8]\d{5})\b")
        with self._lock:
            lead_rows = self._conn.execute(
                "SELECT zone, address, raw_json FROM leads WHERE country = 'IN'"
            ).fetchall()
            pin_rows = self._conn.execute(
                "SELECT pincode, state, district, taluk, lat, lng FROM india_pincodes"
            ).fetchall()

        found_pins: set[str] = set()
        found_zones: set[str] = set()
        for r in lead_rows:
            zn = str(r["zone"] or "").strip().lower()
            if zn:
                found_zones.add(zn)
            addr = str(r["address"] or "")
            for m in pin_re.findall(addr):
                found_pins.add(m)
            rj = str(r["raw_json"] or "")
            for m in pin_re.findall(rj):
                found_pins.add(m)

        covered_pins = 0
        gaps: List[Dict[str, Any]] = []
        cap = max(1, int(limit or 100))
        for p in pin_rows:
            code = str(p["pincode"] or "")
            dist_l = str(p["district"] or "").strip().lower()
            if code in found_pins or (dist_l and dist_l in found_zones):
                covered_pins += 1
            if code not in found_pins and len(gaps) < cap:
                gaps.append(dict(p))

        total_pins = len(pin_rows)
        return {
            "ok": True,
            "total_india_pincodes": total_pins,
            "distinct_pincodes_covered": covered_pins,
            "coverage_pct": round((covered_pins * 100.0 / max(1, total_pins)), 2),
            "sample_uncovered_pins": gaps,
        }

    def queue_pin_gap_jobs(self, limit: int = 50) -> Dict[str, Any]:
        """Queues targeted All-Business Wildcard jobs onto under-covered India Post 6-digit PIN hubs."""
        gaps = self.get_pin_coverage_gaps(limit=limit)
        batch: List[Dict[str, Any]] = []
        for idx, pin in enumerate(gaps["sample_uncovered_pins"]):
            hub = str(pin.get("taluk") or pin.get("district") or pin.get("pincode") or "").strip()
            st = str(pin.get("state") or "India").strip()
            if not hub or not st:
                continue
            batch.append(
                {
                    "id": make_job_id("IN", st, f"{hub} {pin['pincode']}", "Wildcard All Businesses"),
                    "country": "IN",
                    "state": st,
                    "district": str(pin.get("district") or hub),
                    "zone": hub,
                    "lat": float(pin.get("lat") or 0.0),
                    "lng": float(pin.get("lng") or 0.0),
                    "radius_km": 6.0,
                    "category": "Wildcard All Businesses",
                    "subcategories": [f"businesses in {hub} {pin['pincode']}", f"shops services {pin['pincode']}"],
                    "priority": 30_000_000 + idx + 1,
                }
            )
        inserted = self.seed_jobs_bulk(batch)
        return {"ok": True, "queued_pin_gap_jobs": inserted, "total_india_pincodes": gaps["total_india_pincodes"]}

















