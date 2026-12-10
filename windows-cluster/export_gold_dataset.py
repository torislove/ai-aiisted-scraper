"""
windows-cluster/export_gold_dataset.py
Commercial Gold Export Bridge (Cluster SQLite -> B2B CSV & scraper.co.in API-ready JSONL).
Exports ONLY verified genuine leads (quality >= 45, non-junk, 6-digit PIN routed, 0 duplicate phones/placeIds),
partitioned by State / District / Tier (Tier-1_Events, Tier-2_Healthcare, Tier-3_4_B2B),
with zero internal cluster metadata (no node_id, job_id, localhost, or LAN paths).
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from db import ClusterDB
from lead_cleaner import (
    assess_lead_genuineness,
    clean_lead_record,
    repair_phone,
)

TIER_EVENT_TERMS = (
    "wedding", "bridal", "saree", "catering", "banquet", "mandapam", "tent house",
    "florist", "garland", "dj", "sound", "photograph", "videograph", "event",
    "resort", "hotel", "salon", "makeup", "cards", "return gift", "car rental",
)

TIER_HEALTH_TERMS = (
    "hospital", "clinic", "doctor", "physician", "surgeon", "medical", "dental",
    "dentist", "pharma", "pharmacy", "diagnostic", "pathology", "lab", "eye",
    "ophthalmolog", "cardiolog", "oncolog", "neurolog", "gynecolog", "pediatric",
    "orthopedic", "ent ", "ayurveda", "homeopath", "nursing", "maternity", "health",
)

CSV_COLUMNS = [
    "id", "name", "category", "subcategories", "phone", "mobilePhone", "landlinePhone",
    "phones", "email", "emails", "website", "whatsappLink", "facebook", "instagram",
    "linkedin", "address", "locality", "zone", "district", "state", "country",
    "pincode", "lat", "lng", "rating", "reviewCount", "quality_score", "placeId",
]


def _safe_slug(val: str, fallback: str = "General") -> str:
    s = re.sub(r"[^A-Za-z0-9._-]+", "_", str(val or "").strip()).strip("_")
    return s[:64] or fallback


def classify_commercial_tier(category: str) -> str:
    low = str(category or "").lower()
    if any(k in low for k in TIER_EVENT_TERMS):
        return "Tier-1_Events"
    if any(k in low for k in TIER_HEALTH_TERMS):
        return "Tier-2_Healthcare"
    return "Tier-3_4_B2B"


def _to_api_lead(row: Dict[str, Any]) -> Dict[str, Any]:
    raw: Dict[str, Any] = {}
    try:
        raw = json.loads(row.get("raw_json") or "{}")
        if not isinstance(raw, dict):
            raw = {}
    except Exception:
        raw = {}

    merged = {
        **raw,
        "id": str(row.get("id") or raw.get("id") or ""),
        "name": str(row.get("name") or raw.get("name") or "").strip(),
        "category": str(row.get("category") or raw.get("category") or "").strip(),
        "country": str(row.get("country") or raw.get("country") or "IN").strip(),
        "state": str(row.get("state") or raw.get("state") or "").strip(),
        "zone": str(row.get("zone") or raw.get("zone") or "").strip(),
        "address": str(row.get("address") or raw.get("address") or "").strip(),
        "phone": str(row.get("phone") or raw.get("phone") or "").strip(),
        "email": str(row.get("email") or raw.get("email") or "").strip(),
        "website": str(row.get("website") or raw.get("website") or "").strip(),
        "placeId": str(row.get("place_id") or raw.get("placeId") or raw.get("place_id") or "").strip(),
        "quality_score": float(row.get("quality_score") or raw.get("quality_score") or 0.0),
    }
    cleaned = clean_lead_record(
        merged,
        default_country=merged["country"],
        default_state=merged["state"],
        default_zone=merged["zone"],
        default_category=merged["category"],
    )
    socials = cleaned.get("socials") if isinstance(cleaned.get("socials"), dict) else {}
    return {
        "id": merged["id"],
        "name": cleaned.get("name") or merged["name"],
        "category": cleaned.get("category") or merged["category"],
        "subcategories": cleaned.get("subcategories") or [],
        "phone": cleaned.get("phone") or "",
        "mobilePhone": cleaned.get("mobilePhone") or cleaned.get("phone") or "",
        "landlinePhone": cleaned.get("landlinePhone") or "",
        "phones": cleaned.get("phones") or ([cleaned["phone"]] if cleaned.get("phone") else []),
        "email": cleaned.get("email") or "",
        "emails": cleaned.get("emails") or ([cleaned["email"]] if cleaned.get("email") else []),
        "website": cleaned.get("website") or "",
        "whatsappLink": cleaned.get("whatsappLink") or "",
        "socials": {
            k: v for k, v in socials.items() if k in ("facebook", "instagram", "linkedin", "twitter", "youtube") and v
        },
        "address": cleaned.get("address") or "",
        "locality": cleaned.get("locality") or cleaned.get("zone") or "",
        "zone": cleaned.get("zone") or "",
        "district": cleaned.get("district") or cleaned.get("zone") or "",
        "state": cleaned.get("state") or "",
        "country": cleaned.get("country") or "IN",
        "pincode": cleaned.get("pincode") or "",
        "lat": cleaned.get("lat"),
        "lng": cleaned.get("lng"),
        "rating": cleaned.get("rating"),
        "reviewCount": cleaned.get("reviewCount") or 0,
        "quality_score": max(float(merged["quality_score"]), float(cleaned.get("quality_score") or 0.0)),
        "sources": [s for s in (cleaned.get("sources") or []) if s],
        "sourceCount": int(cleaned.get("sourceCount") or 1),
        "placeId": merged["placeId"],
    }


def export_gold_dataset(
    db: ClusterDB,
    out_dir: str | Path,
    min_quality: float = 45.0,
    country_filter: str = "",
    state_filter: str = "",
) -> Dict[str, Any]:
    root = Path(out_dir)
    root.mkdir(parents=True, exist_ok=True)

    clauses = ["quality_score >= ?"]
    params: List[Any] = [float(min_quality)]
    if country_filter:
        clauses.append("UPPER(country) = UPPER(?)")
        params.append(country_filter.strip())
    if state_filter:
        clauses.append("LOWER(state) = LOWER(?)")
        params.append(state_filter.strip())

    where_sql = " AND ".join(clauses)
    with db._lock:
        rows = [
            dict(r)
            for r in db._conn.execute(
                f"SELECT id, country, state, zone, category, place_id, name, phone, phone_normalized, "
                f"email, website, address, source_engine, quality_score, raw_json "
                f"FROM leads WHERE {where_sql} ORDER BY quality_score DESC, updated_at DESC",
                tuple(params),
            ).fetchall()
        ]

    seen_phones: set[str] = set()
    seen_place_ids: set[str] = set()
    seen_ids: set[str] = set()

    quarantined_excluded = 0
    duplicate_keys_skipped = 0
    partition_rows: Dict[Tuple[str, str, str], List[Dict[str, Any]]] = defaultdict(list)

    with_phone = 0
    with_web = 0
    with_email = 0
    with_wa_or_social = 0
    zone_counter: Counter[str] = Counter()

    for row in rows:
        lead = _to_api_lead(row)
        if not lead["name"] or float(lead["quality_score"]) < float(min_quality):
            quarantined_excluded += 1
            continue
        gen = assess_lead_genuineness(
            {**lead, "source_engine": row.get("source_engine") or ""},
            target_state=lead.get("state") or "",
        )
        if not gen.get("is_genuine"):
            quarantined_excluded += 1
            continue

        lid = str(lead.get("id") or "")
        pid = str(lead.get("placeId") or "").strip()
        _, pnorm = repair_phone(lead.get("phone") or lead.get("mobilePhone") or "", lead.get("country") or "IN")
        pnorm = pnorm[-10:]
        if lid and lid in seen_ids:
            duplicate_keys_skipped += 1
            continue
        if pid and pid in seen_place_ids:
            duplicate_keys_skipped += 1
            continue
        if pnorm and len(pnorm) >= 8 and pnorm in seen_phones:
            duplicate_keys_skipped += 1
            continue

        if lid:
            seen_ids.add(lid)
        if pid:
            seen_place_ids.add(pid)
        if pnorm and len(pnorm) >= 8:
            seen_phones.add(pnorm)

        tier = classify_commercial_tier(lead.get("category") or "")
        st = _safe_slug(lead.get("state") or "UnknownState", "UnknownState")
        dist = _safe_slug(lead.get("district") or lead.get("zone") or "General", "General")
        partition_rows[(st, dist, tier)].append(lead)

        if lead.get("phone"):
            with_phone += 1
        if lead.get("website"):
            with_web += 1
        if lead.get("email"):
            with_email += 1
        if lead.get("whatsappLink") or any(lead.get("socials", {}).values()):
            with_wa_or_social += 1
        zone_counter[f"{lead.get('state')}/{lead.get('zone')}"] += 1

    total_genuine = sum(len(v) for v in partition_rows.values())
    partitions_meta: List[Dict[str, Any]] = []

    for (st, dist, tier), items in sorted(partition_rows.items()):
        part_dir = root / st / dist / tier
        part_dir.mkdir(parents=True, exist_ok=True)
        csv_path = part_dir / "leads_gold.csv"
        jsonl_path = part_dir / "leads_gold.jsonl"

        with csv_path.open("w", encoding="utf-8-sig", newline="") as cfh:
            writer = csv.DictWriter(cfh, fieldnames=CSV_COLUMNS)
            writer.writeheader()
            for item in items:
                socials = item.get("socials") or {}
                writer.writerow({
                    "id": item["id"],
                    "name": item["name"],
                    "category": item["category"],
                    "subcategories": ", ".join(item.get("subcategories") or []),
                    "phone": item["phone"],
                    "mobilePhone": item["mobilePhone"],
                    "landlinePhone": item["landlinePhone"],
                    "phones": " | ".join(item.get("phones") or []),
                    "email": item["email"],
                    "emails": " | ".join(item.get("emails") or []),
                    "website": item["website"],
                    "whatsappLink": item["whatsappLink"],
                    "facebook": socials.get("facebook", ""),
                    "instagram": socials.get("instagram", ""),
                    "linkedin": socials.get("linkedin", ""),
                    "address": item["address"],
                    "locality": item["locality"],
                    "zone": item["zone"],
                    "district": item["district"],
                    "state": item["state"],
                    "country": item["country"],
                    "pincode": item["pincode"],
                    "lat": item["lat"] if item["lat"] is not None else "",
                    "lng": item["lng"] if item["lng"] is not None else "",
                    "rating": item["rating"] if item["rating"] is not None else "",
                    "reviewCount": item["reviewCount"],
                    "quality_score": round(float(item["quality_score"]), 1),
                    "placeId": item["placeId"],
                })

        with jsonl_path.open("w", encoding="utf-8") as jfh:
            for item in items:
                jfh.write(json.dumps(item, ensure_ascii=False) + "\n")

        partitions_meta.append({
            "state": st,
            "district": dist,
            "tier": tier,
            "count": len(items),
            "csv": str(csv_path),
            "jsonl": str(jsonl_path),
        })

    denom = max(1, total_genuine)
    summary = {
        "ok": True,
        "exported_at": round(time.time(), 2),
        "out_dir": str(root),
        "min_quality": float(min_quality),
        "total_genuine_leads": total_genuine,
        "quarantined_excluded": quarantined_excluded,
        "duplicate_keys_skipped": duplicate_keys_skipped,
        "with_phone": with_phone,
        "with_phone_pct": round(with_phone * 100.0 / denom, 2),
        "with_website": with_web,
        "with_website_pct": round(with_web * 100.0 / denom, 2),
        "with_email": with_email,
        "with_email_pct": round(with_email * 100.0 / denom, 2),
        "with_whatsapp_or_social": with_wa_or_social,
        "with_whatsapp_or_social_pct": round(with_wa_or_social * 100.0 / denom, 2),
        "partitions_count": len(partitions_meta),
        "top_zones": [{"zone": k, "leads": v} for k, v in zone_counter.most_common(20)],
        "partitions": partitions_meta,
    }
    (root / "export_summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Export verified Gold B2B CSV & API-ready JSONL partitions.")
    parser.add_argument("--db", default=str(Path(__file__).resolve().parent / "data" / "cluster_node_1.db"), help="Path to SQLite cluster DB")
    parser.add_argument(
        "--out-dir",
        default=os.getenv("GOLD_EXPORT_DIR", r"E:\ScraperArchiveVault\gold_export"),
        help="Target output root directory",
    )
    parser.add_argument("--min-quality", type=float, default=45.0)
    parser.add_argument("--country", default="")
    parser.add_argument("--state", default="")
    args = parser.parse_args()

    db = ClusterDB(args.db)
    try:
        res = export_gold_dataset(db, args.out_dir, min_quality=args.min_quality, country_filter=args.country, state_filter=args.state)
        print(json.dumps({k: v for k, v in res.items() if k != "partitions"}, indent=2, ensure_ascii=False))
    finally:
        db.close()


if __name__ == "__main__":
    main()
