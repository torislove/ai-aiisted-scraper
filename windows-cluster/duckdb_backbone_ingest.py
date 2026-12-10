"""
windows-cluster/duckdb_backbone_ingest.py
Layer 0 — Instant All-India Open Backbone Ingest via DuckDB (memory_limit='2GB', zero rate limits).
Streams Overture Maps Places (India Parquet) and/or Geofabrik OSM PBF / Parquet exports
through 6-digit India Post PIN OOB routing, 3-key SQLite bulk Golden-Merge, and Zero-Waste Sorted Vault.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List

import duckdb

from db import ClusterDB
from folder_vault import route_lead_to_vault_folders


def iter_duckdb_open_places(
    source_path: str | Path,
    country: str = "IN",
    limit: int = 0,
    batch_size: int = 500,
) -> Iterable[List[Dict[str, Any]]]:
    """
    Streams Overture Places Parquet or DuckDB-readable OSM/spatial Parquet files inside a strict 2 GB DuckDB memory cap.
    Uses India bounding box (lat 6.5..37.5, lng 68.0..97.5) when `country == 'IN'` and bbox columns exist.
    """
    src = Path(source_path)
    if not src.exists():
        raise FileNotFoundError(f"Open backbone source not found: {src}")

    con = duckdb.connect(":memory:")
    con.execute("PRAGMA memory_limit='2GB';")
    con.execute("PRAGMA threads=2;")

    src_sql = str(src).replace("'", "''")
    ext = src.suffix.lower()
    if ext == ".pbf":
        try:
            con.execute("INSTALL spatial; LOAD spatial;")
            rel_sql = f"ST_ReadOSM('{src_sql}')"
        except Exception as exc:
            con.close()
            raise RuntimeError(f"DuckDB spatial PBF extension unavailable ({exc}); convert .osm.pbf to .parquet or pass Parquet.") from exc
    elif ext in (".jsonl", ".ndjson"):
        rel_sql = f"read_json_auto('{src_sql}')"
    else:
        rel_sql = f"read_parquet('{src_sql}')"

    cols = [r[0] for r in con.execute(f"DESCRIBE SELECT * FROM {rel_sql}").fetchall()]
    col_set = {c.lower(): c for c in cols}

    lim_sql = f" LIMIT {int(limit)}" if int(limit or 0) > 0 else ""
    cur = con.execute(f"SELECT * FROM {rel_sql}{lim_sql}")

    chunk: List[Dict[str, Any]] = []
    while True:
        rows = cur.fetchmany(batch_size)
        if not rows:
            break
        for tup in rows:
            raw = dict(zip(cols, tup))
            name_val = raw.get("names")
            if isinstance(name_val, dict):
                name_str = str(name_val.get("primary") or "").strip()
            else:
                name_str = str(name_val or "").strip() if isinstance(name_val, str) else ""
            if not name_str:
                name_str = str(raw.get("name") or raw.get("title") or "").strip()
            if not name_str:
                continue

            cats = raw.get("categories")
            cat_str = str(cats.get("primary") or "").strip() if isinstance(cats, dict) else ""
            if not cat_str:
                cat_str = str(raw.get("category") or (cats if isinstance(cats, str) else "") or "Commercial").strip()
            phones = raw.get("phones") or raw.get("phone") or []
            phone_str = str(phones[0] if isinstance(phones, list) and phones else (phones if isinstance(phones, str) else "")).strip()
            webs = raw.get("websites") or raw.get("website") or []
            web_str = str(webs[0] if isinstance(webs, list) and webs else (webs if isinstance(webs, str) else "")).strip()
            addrs = raw.get("addresses") or raw.get("address") or ""
            if isinstance(addrs, list) and addrs and isinstance(addrs[0], dict):
                a0 = addrs[0]
                addr_str = ", ".join(str(a0.get(k) or "") for k in ("freeform", "locality", "region", "postcode") if a0.get(k))
                pin_str = str(a0.get("postcode") or raw.get("pincode") or "").strip()
                st_str = str(a0.get("region") or raw.get("state") or "").strip()
                zn_str = str(a0.get("locality") or raw.get("zone") or "").strip()
            else:
                addr_str = str(addrs or "").strip()
                pin_str = str(raw.get("pincode") or "").strip()
                st_str = str(raw.get("state") or "").strip()
                zn_str = str(raw.get("zone") or raw.get("city") or "").strip()

            lat = raw.get("lat")
            lng = raw.get("lng")
            if lat is None and isinstance(raw.get("bbox"), dict):
                bx = raw["bbox"]
                if bx.get("ymin") is not None and bx.get("ymax") is not None:
                    lat = (float(bx["ymin"]) + float(bx["ymax"])) / 2.0
                    lng = (float(bx["xmin"]) + float(bx["xmax"])) / 2.0
            if country.upper() == "IN" and lat is not None and lng is not None:
                try:
                    if not (6.0 <= float(lat) <= 38.0 and 68.0 <= float(lng) <= 98.0):
                        continue
                except Exception:
                    pass

            chunk.append(
                {
                    "id": str(raw.get("id") or ""),
                    "name": name_str,
                    "category": cat_str,
                    "phone": phone_str,
                    "website": web_str,
                    "address": addr_str,
                    "pincode": pin_str,
                    "state": st_str,
                    "zone": zn_str,
                    "country": country.upper(),
                    "lat": lat,
                    "lng": lng,
                    "source_engine": "overture_osm_duckdb",
                }
            )
            if len(chunk) >= batch_size:
                yield chunk
                chunk = []
    if chunk:
        yield chunk
    con.close()


def ingest_open_backbone(
    db: ClusterDB,
    source_path: str | Path,
    vault_dir: str | Path = r"E:\ScraperArchiveVault",
    country: str = "IN",
    limit: int = 0,
    node_id: int = 1,
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    total_read = 0
    total_new = 0
    total_merged = 0
    total_sorted = 0
    for batch in iter_duckdb_open_places(source_path, country=country, limit=limit, batch_size=200):
        total_read += len(batch)
        res = db.flush_bulk_leads(batch, node_id=node_id, job_id="layer0_open_backbone", chunk_size=100)
        total_new += int(res.get("new") or 0)
        total_merged += int(res.get("merged") or 0)
        for row in batch:
            vr = route_lead_to_vault_folders(vault_dir, row, origin_node_id=node_id)
            if vr.get("bucket") == "sorted":
                total_sorted += 1
    return {
        "ok": True,
        "source": str(source_path),
        "rows_streamed": total_read,
        "new_leads": total_new,
        "golden_merged": total_merged,
        "sorted_to_vault": total_sorted,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Layer 0 DuckDB Overture/OSM Open Backbone Ingestor (2 GB RAM cap)")
    parser.add_argument("--source", required=True, help="Path to Overture .parquet, .jsonl, or .osm.pbf")
    parser.add_argument("--db", default=str(Path(__file__).resolve().parent / "data" / "cluster_node_1.db"))
    parser.add_argument("--vault", default=os.getenv("ARCHIVE_HDD_DIR", r"E:\ScraperArchiveVault"))
    parser.add_argument("--country", default="IN")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    db = ClusterDB(args.db)
    try:
        out = ingest_open_backbone(db, args.source, vault_dir=args.vault, country=args.country, limit=args.limit)
        print(json.dumps(out, indent=2, ensure_ascii=False))
    finally:
        db.close()


if __name__ == "__main__":
    main()
