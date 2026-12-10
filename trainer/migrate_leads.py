"""Unifies all scraped SQLite leads (PC #1 cluster DB, E:\\ vault DBs, server cold DB)
into E:\\ScraperArchiveVault\\master_leads.db + server/db/vendors_cold.sqlite + clean CSVs.
Zero .jsonl waste produced.
"""

from __future__ import annotations

import csv
import glob
import hashlib
import json
import os
import re
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, Tuple


REPO_ROOT = Path(__file__).resolve().parent.parent
VAULT_ROOT = Path(os.getenv("MASTER_VAULT_DIR", r"E:\ScraperArchiveVault"))
MASTER_DB_PATH = VAULT_ROOT / "master_leads.db"
EXPORTS_DIR = VAULT_ROOT / "exports"
COLD_DB_PATH = REPO_ROOT / "server" / "db" / "vendors_cold.sqlite"
FOLDERS_JSON_PATH = REPO_ROOT / "server" / "db" / "scrape_folders.json"

INSTALLED_CLUSTER_DB = Path(
    r"C:\Users\manoj\AppData\Local\Programs\ScraperCyberCommand\windows-cluster\data\cluster_node_1.db"
)
REPO_CLUSTER_DB = REPO_ROOT / "windows-cluster" / "data" / "cluster_node_1.db"


def norm_phone(raw: str) -> str:
    digits = re.sub(r"\D+", "", str(raw or ""))
    if len(digits) >= 10:
        return digits[-10:]
    return digits


def norm_key(name: str, zone: str, phone_n: str, place_id: str) -> str:
    if place_id and len(place_id.strip()) >= 8:
        return f"pid:{place_id.strip()}"
    if phone_n and len(phone_n) >= 10:
        return f"ph:{phone_n}"
    clean_n = re.sub(r"[^a-z0-9]+", "", str(name or "").lower())
    clean_z = re.sub(r"[^a-z0-9]+", "", str(zone or "").lower())
    return f"nz:{clean_n}_{clean_z}"


def safe_lead_id(dedupe_key: str, raw_id: str = "") -> str:
    if raw_id and str(raw_id).strip():
        return str(raw_id).strip()[:80]
    return "lead_" + hashlib.sha1(dedupe_key.encode("utf-8", errors="ignore")).hexdigest()[:16]


def pick_richer(a: Dict[str, Any], b: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(a)
    for k, v in b.items():
        if v in (None, "", [], {}, 0) and out.get(k) not in (None, "", [], {}):
            continue
        if k == "quality_score":
            out[k] = max(float(out.get(k) or 0.0), float(v or 0.0))
        elif out.get(k) in (None, "", [], {}, 0):
            out[k] = v
    return out


def init_master_db(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA busy_timeout = 15000;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS leads (
            id TEXT PRIMARY KEY,
            dedupe_key TEXT UNIQUE NOT NULL,
            country TEXT NOT NULL DEFAULT 'IN',
            state TEXT NOT NULL DEFAULT '',
            district TEXT NOT NULL DEFAULT '',
            zone TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT '',
            pincode TEXT NOT NULL DEFAULT '',
            place_id TEXT NOT NULL DEFAULT '',
            name TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            phone_normalized TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            website TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            lat REAL,
            lng REAL,
            source_engine TEXT NOT NULL DEFAULT '',
            quality_score REAL NOT NULL DEFAULT 0.0,
            raw_json TEXT NOT NULL DEFAULT '{}',
            updated_at REAL NOT NULL DEFAULT 0.0
        );
        CREATE INDEX IF NOT EXISTS idx_m_state_zone ON leads(country, state, zone);
        CREATE INDEX IF NOT EXISTS idx_m_cat ON leads(category);
        CREATE INDEX IF NOT EXISTS idx_m_phone ON leads(phone_normalized);
        CREATE INDEX IF NOT EXISTS idx_m_pid ON leads(place_id);

        DROP TABLE IF EXISTS india_pincodes;
        CREATE TABLE india_pincodes (
            pincode TEXT PRIMARY KEY,
            state TEXT NOT NULL DEFAULT '',
            district TEXT NOT NULL DEFAULT '',
            taluk TEXT NOT NULL DEFAULT '',
            lat REAL NOT NULL DEFAULT 0.0,
            lng REAL NOT NULL DEFAULT 0.0
        );
        """
    )


def build_cold_record(rec: Dict[str, Any]) -> Tuple[Any, ...]:
    raw_obj: Dict[str, Any] = {}
    if isinstance(rec.get("raw_json"), str) and rec["raw_json"].strip().startswith("{"):
        try:
            raw_obj = json.loads(rec["raw_json"])
        except Exception:
            raw_obj = {}
    name = str(rec.get("name") or raw_obj.get("name") or "").strip()
    phone = str(rec.get("phone") or raw_obj.get("phone") or raw_obj.get("mobilePhone") or "").strip()
    phone_n = rec.get("phone_normalized") or norm_phone(phone)
    email = str(rec.get("email") or raw_obj.get("email") or "").strip()
    website = str(rec.get("website") or raw_obj.get("website") or "").strip()
    address = str(rec.get("address") or raw_obj.get("address") or "").strip()
    state = str(rec.get("state") or raw_obj.get("state") or "").strip()
    district = str(rec.get("district") or raw_obj.get("district") or raw_obj.get("city") or "").strip()
    zone = str(rec.get("zone") or raw_obj.get("zone") or raw_obj.get("locality") or "").strip()
    category = str(rec.get("category") or raw_obj.get("category") or "Commercial").strip()
    country = str(rec.get("country") or raw_obj.get("country") or "IN").strip().upper()
    place_id = str(rec.get("place_id") or raw_obj.get("placeId") or "").strip()
    lat = rec.get("lat") if rec.get("lat") is not None else raw_obj.get("lat")
    lng = rec.get("lng") if rec.get("lng") is not None else raw_obj.get("lng")
    try:
        lat_f = float(lat) if lat not in (None, "") else None
        lng_f = float(lng) if lng not in (None, "") else None
    except Exception:
        lat_f, lng_f = None, None
    sid = f"master_vault_{country.lower()}_{re.sub(r'[^a-z0-9]+', '_', state.lower() or 'general')}"
    payload = {
        **raw_obj,
        "id": rec["id"],
        "name": name,
        "phone": phone,
        "mobilePhone": raw_obj.get("mobilePhone") or phone,
        "phones": raw_obj.get("phones") or ([phone] if phone else []),
        "email": email,
        "emails": raw_obj.get("emails") or ([email] if email else []),
        "website": website,
        "address": address,
        "zone": zone,
        "locality": zone,
        "city": district or zone or state,
        "district": district or zone,
        "state": state,
        "country": country,
        "category": category,
        "subcategory": raw_obj.get("subcategory") or category,
        "placeId": place_id,
        "lat": lat_f,
        "lng": lng_f,
        "source": rec.get("source_engine") or raw_obj.get("source") or "master_cluster",
        "qualityScore": float(rec.get("quality_score") or raw_obj.get("qualityScore") or 0.0),
        "sessionId": raw_obj.get("sessionId") or sid,
        "sessionIds": raw_obj.get("sessionIds") or [sid],
    }
    keys = []
    if place_id:
        keys.append(f"p:{place_id}")
    if phone_n:
        keys.append(f"ph:{phone_n}")
    city_l = (district or zone or state).strip().lower()
    upd_ms = int(float(rec.get("updated_at") or time.time()) * 1000)
    return (
        rec["id"],
        place_id,
        city_l,
        lat_f,
        lng_f,
        json.dumps(keys),
        json.dumps(payload["sessionIds"]),
        json.dumps(payload, ensure_ascii=False),
        upd_ms,
    )


def migrate() -> None:
    VAULT_ROOT.mkdir(parents=True, exist_ok=True)
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    unified: Dict[str, Dict[str, Any]] = {}
    id_to_dk: Dict[str, str] = {}
    pincodes_rows = []

    def ingest_row(rec: Dict[str, Any]) -> None:
        name = str(rec.get("name") or "").strip()
        if not name:
            return
        pid = str(rec.get("place_id") or "").strip()
        ph_n = str(rec.get("phone_normalized") or norm_phone(rec.get("phone") or "")).strip()
        zone = str(rec.get("zone") or "").strip()
        dk = norm_key(name, zone, ph_n, pid)
        rid = safe_lead_id(dk, str(rec.get("id") or ""))
        if rid in id_to_dk and id_to_dk[rid] != dk:
            dk = id_to_dk[rid]
        rec["dedupe_key"] = dk
        rec["phone_normalized"] = ph_n
        rec["id"] = rid
        id_to_dk[rid] = dk
        if dk in unified:
            unified[dk] = pick_richer(unified[dk], rec)
        else:
            unified[dk] = rec

    # 1. Read cluster DBs + india_pincodes
    for db_p in [REPO_CLUSTER_DB, INSTALLED_CLUSTER_DB]:
        if not db_p.exists():
            continue
        c = sqlite3.connect(str(db_p))
        c.row_factory = sqlite3.Row
        try:
            for r in c.execute("SELECT * FROM leads"):
                d = dict(r)
                raw_o = {}
                try:
                    raw_o = json.loads(d.get("raw_json") or "{}")
                except Exception:
                    pass
                d["district"] = str(raw_o.get("district") or raw_o.get("city") or "")
                d["pincode"] = str(raw_o.get("pincode") or raw_o.get("postalCode") or "")
                d["lat"] = raw_o.get("lat")
                d["lng"] = raw_o.get("lng")
                ingest_row(d)
            if not pincodes_rows:
                try:
                    pincodes_rows = c.execute("SELECT pincode, state, district, taluk, lat, lng FROM india_pincodes").fetchall()
                except Exception:
                    pass
        finally:
            c.close()

    # 2. Read E:\ vault per-state DBs
    for vp in sorted(glob.glob(str(VAULT_ROOT / "vault" / "**" / "*.db"), recursive=True)):
        c = sqlite3.connect(vp)
        c.row_factory = sqlite3.Row
        try:
            for r in c.execute("SELECT * FROM vault_leads"):
                d = dict(r)
                d.setdefault("raw_json", "{}")
                ingest_row(d)
        except Exception as exc:
            print(f"[warn] skip {vp}: {exc}")
        finally:
            c.close()

    # 3. Read server/db/vendors_cold.sqlite so master DB is truly complete
    existing_cold_ids = set()
    if COLD_DB_PATH.exists():
        c = sqlite3.connect(str(COLD_DB_PATH))
        try:
            for row_id, data_s, upd in c.execute("SELECT id, data_json, updated_at FROM cold_leads"):
                existing_cold_ids.add(str(row_id))
                try:
                    obj = json.loads(data_s)
                except Exception:
                    continue
                ingest_row(
                    {
                        "id": str(row_id),
                        "country": str(obj.get("country") or "IN"),
                        "state": str(obj.get("state") or ""),
                        "district": str(obj.get("district") or obj.get("city") or ""),
                        "zone": str(obj.get("zone") or obj.get("locality") or ""),
                        "category": str(obj.get("category") or "Commercial"),
                        "pincode": str(obj.get("pincode") or obj.get("postalCode") or ""),
                        "place_id": str(obj.get("placeId") or obj.get("place_id") or ""),
                        "name": str(obj.get("name") or ""),
                        "phone": str(obj.get("phone") or obj.get("mobilePhone") or ""),
                        "email": str(obj.get("email") or ""),
                        "website": str(obj.get("website") or ""),
                        "address": str(obj.get("address") or ""),
                        "lat": obj.get("lat"),
                        "lng": obj.get("lng"),
                        "source_engine": str(obj.get("source") or "master_cold"),
                        "quality_score": float(obj.get("qualityScore") or 0.0),
                        "raw_json": data_s,
                        "updated_at": float(upd or 0) / 1000.0,
                    }
                )
        finally:
            c.close()

    print(f"[migrate] Unified unique leads: {len(unified)} (pincodes: {len(pincodes_rows)})")

    # 4. Write E:\ScraperArchiveVault\master_leads.db
    mconn = sqlite3.connect(str(MASTER_DB_PATH))
    init_master_db(mconn)
    mconn.executemany(
        """
        INSERT INTO leads (
            id, dedupe_key, country, state, district, zone, category, pincode,
            place_id, name, phone, phone_normalized, email, website, address,
            lat, lng, source_engine, quality_score, raw_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(dedupe_key) DO UPDATE SET
            phone = COALESCE(NULLIF(excluded.phone, ''), leads.phone),
            phone_normalized = COALESCE(NULLIF(excluded.phone_normalized, ''), leads.phone_normalized),
            email = COALESCE(NULLIF(excluded.email, ''), leads.email),
            website = COALESCE(NULLIF(excluded.website, ''), leads.website),
            address = COALESCE(NULLIF(excluded.address, ''), leads.address),
            quality_score = MAX(leads.quality_score, excluded.quality_score),
            updated_at = MAX(leads.updated_at, excluded.updated_at)
        """,
        [
            (
                r["id"],
                r["dedupe_key"],
                str(r.get("country") or "IN")[:8],
                str(r.get("state") or "")[:120],
                str(r.get("district") or "")[:120],
                str(r.get("zone") or "")[:140],
                str(r.get("category") or "Commercial")[:160],
                str(r.get("pincode") or "")[:16],
                str(r.get("place_id") or "")[:160],
                str(r.get("name") or "")[:240],
                str(r.get("phone") or "")[:80],
                str(r.get("phone_normalized") or "")[:24],
                str(r.get("email") or "")[:160],
                str(r.get("website") or "")[:240],
                str(r.get("address") or "")[:400],
                float(r["lat"]) if r.get("lat") not in (None, "") else None,
                float(r["lng"]) if r.get("lng") not in (None, "") else None,
                str(r.get("source_engine") or "")[:80],
                float(r.get("quality_score") or 0.0),
                str(r.get("raw_json") or "{}"),
                float(r.get("updated_at") or time.time()),
            )
            for r in unified.values()
        ],
    )
    if pincodes_rows:
        mconn.executemany(
            "INSERT OR IGNORE INTO india_pincodes (pincode, state, district, taluk, lat, lng) VALUES (?, ?, ?, ?, ?, ?)",
            [tuple(r) for r in pincodes_rows],
        )
    mconn.commit()
    final_master_cnt = mconn.execute("SELECT COUNT(*) FROM leads").fetchone()[0]
    mconn.close()

    # 5. Upsert new records into server/db/vendors_cold.sqlite so Master Fleet UI sees everything
    COLD_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    cconn = sqlite3.connect(str(COLD_DB_PATH))
    cconn.execute("PRAGMA journal_mode = WAL;")
    cconn.execute("PRAGMA busy_timeout = 10000;")
    to_cold = [build_cold_record(r) for r in unified.values() if r["id"] not in existing_cold_ids]
    if to_cold:
        cconn.executemany(
            """
            INSERT INTO cold_leads (id, place_id, city, lat, lng, keys_json, sids_json, data_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              place_id = excluded.place_id,
              city = excluded.city,
              data_json = excluded.data_json,
              updated_at = excluded.updated_at
            """,
            to_cold,
        )
        cconn.commit()
    final_cold_cnt = cconn.execute("SELECT COUNT(*) FROM cold_leads").fetchone()[0]
    cconn.close()

    # 6. Export clean per-state CSVs (NO .jsonl files!)
    by_state: Dict[str, list] = {}
    for r in unified.values():
        st = re.sub(r'[<>:"/\\|?*]+', "_", str(r.get("state") or "General").strip() or "General")
        by_state.setdefault(st, []).append(r)
    for st, rows in by_state.items():
        out_csv = EXPORTS_DIR / f"{st}.csv"
        with open(out_csv, "w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["Name", "Category", "Phone", "Email", "Website", "Zone", "District", "State", "Country", "Pincode", "Address", "Quality", "Source"])
            for r in rows:
                w.writerow([
                    r.get("name", ""), r.get("category", ""), r.get("phone", ""), r.get("email", ""),
                    r.get("website", ""), r.get("zone", ""), r.get("district", ""), r.get("state", ""),
                    r.get("country", "IN"), r.get("pincode", ""), r.get("address", ""),
                    r.get("quality_score", 0.0), r.get("source_engine", ""),
                ])

    print(f"[migrate] COMPLETE -> master_leads.db={final_master_cnt}, vendors_cold.sqlite={final_cold_cnt} (+{len(to_cold)} synced), CSV states={len(by_state)}")


if __name__ == "__main__":
    migrate()
