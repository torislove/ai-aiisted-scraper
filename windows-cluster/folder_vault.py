"""
windows-cluster/folder_vault.py
Phase 6 Zero-Waste Auto-Sorted Folder Vault Hierarchy:
  - Genuine leads  -> E:\ScraperArchiveVault\sorted_leads\<Country>\<State>\<District>\<Zone>\<Tier>\<Category>.jsonl
  - Genuine OOB    -> also appended to E:\ScraperArchiveVault\oob_rescued\<Target_State>\<Target_District>_rescued.jsonl
  - Junk stubs     -> E:\ScraperArchiveVault\quarantine_negatives\<YYYY-MM-DD>_junk_stubs.jsonl
  - 10s-cached live Vault Folder Tree + clean deduplicated CSV / JSONL export
"""

from __future__ import annotations

import csv
import datetime
import io
import json
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from export_gold_dataset import CSV_COLUMNS, classify_commercial_tier
from lead_cleaner import assess_lead_genuineness, clean_lead_record, repair_phone

COUNTRY_FOLDER_MAP = {
    "IN": "India",
    "US": "United_States",
    "GB": "United_Kingdom",
    "AU": "Australia",
    "AE": "UAE",
}

_FILE_LOCK = threading.Lock()
_TREE_CACHE: Dict[str, Any] = {"ts": 0.0, "root": "", "data": None}


def _slug(val: str, fallback: str = "General") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", str(val or "").strip()).strip("_")
    return cleaned[:64] or fallback


def _tier_folder(category: str) -> str:
    t = classify_commercial_tier(category)
    if t == "Tier-1_Events":
        return "Tier1_Events"
    if t == "Tier-2_Healthcare":
        return "Tier2_Hospitals"
    low = str(category or "").lower()
    if "wildcard" in low or "all business" in low:
        return "Tier4_Wildcards"
    return "Tier3_Commercial"


def _append_jsonl_atomic(target: Path, row: Dict[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(row, ensure_ascii=False) + "\n"
    with _FILE_LOCK:
        with target.open("a", encoding="utf-8") as fh:
            fh.write(line)


def route_lead_to_vault_folders(
    vault_root: str | Path,
    lead: Dict[str, Any],
    origin_node_id: int = 1,
) -> Dict[str, Any]:
    """
    Classifies and persists a lead cleanly into Zero-Waste sorted folders:
      - Junk / stub (`is_genuine == False`) -> `quarantine_negatives/<YYYY-MM-DD>_junk_stubs.jsonl`
      - Genuine -> `sorted_leads/<Country>/<State>/<District>/<Zone>/<Tier>/<Category>.jsonl`
      - Out-of-bounds (`routed_to_true_zone == True`) -> ALSO logged in `oob_rescued/<Target_State>/<Target_District>_rescued.jsonl`
    """
    root = Path(vault_root)
    cleaned = clean_lead_record(
        lead,
        default_country=str(lead.get("country") or "IN"),
        default_state=str(lead.get("state") or ""),
        default_zone=str(lead.get("zone") or ""),
        default_category=str(lead.get("category") or "General"),
    )
    is_gen = cleaned.get("is_genuine")
    if is_gen is None:
        gen = assess_lead_genuineness(cleaned, target_state=str(cleaned.get("state") or ""))
        is_gen = bool(gen.get("is_genuine"))
        cleaned["is_genuine"] = is_gen

    if not is_gen:
        day_str = datetime.datetime.utcnow().strftime("%Y-%m-%d")
        q_file = root / "quarantine_negatives" / f"{day_str}_junk_stubs.jsonl"
        _append_jsonl_atomic(
            q_file,
            {
                **cleaned,
                "origin_node_id": int(origin_node_id or 1),
                "quarantined_at": round(time.time(), 2),
            },
        )
        return {"bucket": "quarantine", "path": str(q_file), "lead": cleaned}

    cc = str(cleaned.get("country") or "IN").upper()
    country_dir = COUNTRY_FOLDER_MAP.get(cc, _slug(cc, "India"))
    state_dir = _slug(cleaned.get("state") or "Unknown_State", "Unknown_State")
    dist_dir = _slug(cleaned.get("district") or cleaned.get("zone") or "General", "General")
    zone_dir = _slug(cleaned.get("zone") or dist_dir, dist_dir)
    tier_dir = _tier_folder(str(cleaned.get("category") or "General"))
    cat_file = _slug(cleaned.get("category") or "General", "General") + ".jsonl"

    sorted_path = root / "sorted_leads" / country_dir / state_dir / dist_dir / zone_dir / tier_dir / cat_file
    record = {
        **cleaned,
        "origin_node_id": int(lead.get("origin_node_id") or lead.get("node_id") or origin_node_id or 1),
        "vaulted_at": round(time.time(), 2),
    }
    _append_jsonl_atomic(sorted_path, record)

    oob_path = None
    if cleaned.get("routed_to_true_zone"):
        oob_file = root / "oob_rescued" / state_dir / f"{dist_dir}_rescued.jsonl"
        _append_jsonl_atomic(
            oob_file,
            {
                **record,
                "origin_scan_zone": str(cleaned.get("origin_scan_zone") or lead.get("origin_scan_zone") or ""),
                "origin_scan_state": str(cleaned.get("origin_scan_state") or lead.get("origin_scan_state") or ""),
            },
        )
        oob_path = str(oob_file)

    return {"bucket": "sorted", "path": str(sorted_path), "oob_path": oob_path, "lead": record}


def _count_jsonl_lines(fp: Path) -> int:
    try:
        with fp.open("r", encoding="utf-8", errors="ignore") as fh:
            return sum(1 for ln in fh if ln.strip())
    except Exception:
        return 0


def _normalize_roots(vault_root: Any) -> List[Path]:
    if isinstance(vault_root, (list, tuple, set)):
        return [Path(r) for r in vault_root if r]
    return [Path(vault_root)]


def build_vault_tree(
    vault_root: Any,
    ttl_sec: float = 10.0,
) -> Dict[str, Any]:
    """Builds 10s-cached unified live hierarchy merging sorted_leads/, oob_rescued/, and quarantine_negatives/ across all vault drives."""
    roots = _normalize_roots(vault_root)
    cache_key = "|".join(str(r) for r in roots)
    now = time.time()
    if (
        _TREE_CACHE["data"] is not None
        and _TREE_CACHE["root"] == cache_key
        and (now - float(_TREE_CACHE["ts"])) < float(ttl_sec)
    ):
        return _TREE_CACHE["data"]

    merged: Dict[str, Dict[str, Any]] = {}
    oob_total = 0
    quarantine_total = 0

    for root in roots:
        sorted_root = root / "sorted_leads"
        if sorted_root.exists():
            for fp in sorted_root.rglob("*.jsonl"):
                rel = fp.relative_to(sorted_root).parts
                if len(rel) < 6:
                    continue
                c_slug, s_slug, d_slug, z_slug, t_slug = rel[0], rel[1], rel[2], rel[3], rel[4]
                cnt = _count_jsonl_lines(fp)
                c_node = merged.setdefault(c_slug, {"name": c_slug.replace("_", " "), "slug": c_slug, "count": 0, "_states": {}})
                c_node["count"] += cnt
                s_node = c_node["_states"].setdefault(s_slug, {"name": s_slug.replace("_", " "), "slug": s_slug, "count": 0, "_districts": {}})
                s_node["count"] += cnt
                d_node = s_node["_districts"].setdefault(d_slug, {"name": d_slug.replace("_", " "), "slug": d_slug, "count": 0, "_zones": {}})
                d_node["count"] += cnt
                z_node = d_node["_zones"].setdefault(z_slug, {"name": z_slug.replace("_", " "), "slug": z_slug, "count": 0, "_tiers": {}})
                z_node["count"] += cnt
                t_node = z_node["_tiers"].setdefault(t_slug, {"name": t_slug, "count": 0, "_cats": {}})
                t_node["count"] += cnt
                cat_entry = t_node["_cats"].setdefault(fp.name, {"name": fp.stem.replace("_", " "), "file": fp.name, "count": 0})
                cat_entry["count"] += cnt

        oob_root = root / "oob_rescued"
        if oob_root.exists():
            for f in oob_root.rglob("*.jsonl"):
                oob_total += _count_jsonl_lines(f)

        q_root = root / "quarantine_negatives"
        if q_root.exists():
            for f in q_root.rglob("*.jsonl"):
                quarantine_total += _count_jsonl_lines(f)

    countries: List[Dict[str, Any]] = []
    total_sorted = 0
    for c_slug in sorted(merged):
        c_node = merged[c_slug]
        total_sorted += c_node["count"]
        states_out: List[Dict[str, Any]] = []
        for s_slug in sorted(c_node["_states"]):
            s_node = c_node["_states"][s_slug]
            dists_out: List[Dict[str, Any]] = []
            for d_slug in sorted(s_node["_districts"]):
                d_node = s_node["_districts"][d_slug]
                zones_out: List[Dict[str, Any]] = []
                for z_slug in sorted(d_node["_zones"]):
                    z_node = d_node["_zones"][z_slug]
                    tiers_out: List[Dict[str, Any]] = []
                    for t_slug in sorted(z_node["_tiers"]):
                        t_node = z_node["_tiers"][t_slug]
                        cats_out = [t_node["_cats"][fn] for fn in sorted(t_node["_cats"])]
                        tiers_out.append({"name": t_node["name"], "count": t_node["count"], "categories": cats_out})
                    zones_out.append({"name": z_node["name"], "slug": z_node["slug"], "count": z_node["count"], "tiers": tiers_out})
                dists_out.append({"name": d_node["name"], "slug": d_node["slug"], "count": d_node["count"], "zones": zones_out})
            states_out.append({"name": s_node["name"], "slug": s_node["slug"], "count": s_node["count"], "districts": dists_out})
        countries.append({"name": c_node["name"], "slug": c_node["slug"], "count": c_node["count"], "states": states_out})

    res = {
        "ok": True,
        "cached_at": round(now, 2),
        "vault_root": str(roots[0]),
        "vault_roots": [str(r) for r in roots],
        "total_sorted_leads": total_sorted,
        "oob_rescued_total": oob_total,
        "quarantine_total": quarantine_total,
        "countries": countries,
    }
    _TREE_CACHE["ts"] = now
    _TREE_CACHE["root"] = cache_key
    _TREE_CACHE["data"] = res
    return res


def export_vault_folder_filtered(
    vault_root: Any,
    state: str = "",
    district: str = "",
    zone: str = "",
    fmt: str = "csv",
) -> Tuple[bytes, str, str]:
    """Reads genuine sorted_leads files across all vault drives matching filters, deduplicates phones/placeIds, outputs CSV or JSONL."""
    roots = _normalize_roots(vault_root)
    st_slug = _slug(state, "") if state else ""
    dt_slug = _slug(district, "") if district else ""
    zn_slug = _slug(zone, "") if zone else ""

    rows: List[Dict[str, Any]] = []
    seen_ids: set[str] = set()
    seen_pids: set[str] = set()
    seen_phones: set[str] = set()

    for root in roots:
        sorted_root = Path(root) / "sorted_leads"
        if not sorted_root.exists():
            continue
        for fp in sorted_root.rglob("*.jsonl"):
            rel_parts = fp.relative_to(sorted_root).parts
            # rel_parts: Country / State / District / Zone / Tier / Category.jsonl
            if len(rel_parts) >= 4:
                if st_slug and rel_parts[1].lower() != st_slug.lower():
                    continue
                if dt_slug and rel_parts[2].lower() != dt_slug.lower():
                    continue
                if zn_slug and rel_parts[3].lower() != zn_slug.lower():
                    continue
            for ln in fp.read_text(encoding="utf-8", errors="ignore").splitlines():
                if not ln.strip():
                    continue
                try:
                    item = json.loads(ln)
                except Exception:
                    continue
                if item.get("is_genuine") is False:
                    continue
                lid = str(item.get("id") or "")
                pid = str(item.get("placeId") or item.get("place_id") or "").strip()
                _, pnorm = repair_phone(item.get("phone") or item.get("mobilePhone") or "", item.get("country") or "IN")
                p10 = pnorm[-10:]
                if lid and lid in seen_ids:
                    continue
                if pid and pid in seen_pids:
                    continue
                if p10 and len(p10) >= 8 and p10 in seen_phones:
                    continue
                if lid:
                    seen_ids.add(lid)
                if pid:
                    seen_pids.add(pid)
                if p10 and len(p10) >= 8:
                    seen_phones.add(p10)
                rows.append(item)

    tag = "_".join(x for x in (st_slug or "all", dt_slug, zn_slug) if x)
    clean_fmt = str(fmt or "csv").strip().lower()
    if clean_fmt == "jsonl":
        body = "\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + ("\n" if rows else "")
        return body.encode("utf-8"), f"vault_{tag}.jsonl", "application/x-ndjson"

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=CSV_COLUMNS)
    writer.writeheader()
    for item in rows:
        socials = item.get("socials") if isinstance(item.get("socials"), dict) else {}
        writer.writerow({
            "id": item.get("id", ""),
            "name": item.get("name", ""),
            "category": item.get("category", ""),
            "subcategories": ", ".join(item.get("subcategories") or []),
            "phone": item.get("phone", ""),
            "mobilePhone": item.get("mobilePhone") or item.get("phone", ""),
            "landlinePhone": item.get("landlinePhone", ""),
            "phones": " | ".join(item.get("phones") or []),
            "email": item.get("email", ""),
            "emails": " | ".join(item.get("emails") or []),
            "website": item.get("website", ""),
            "whatsappLink": item.get("whatsappLink", ""),
            "facebook": socials.get("facebook", ""),
            "instagram": socials.get("instagram", ""),
            "linkedin": socials.get("linkedin", ""),
            "address": item.get("address", ""),
            "locality": item.get("locality") or item.get("zone", ""),
            "zone": item.get("zone", ""),
            "district": item.get("district") or item.get("zone", ""),
            "state": item.get("state", ""),
            "country": item.get("country", "IN"),
            "pincode": item.get("pincode", ""),
            "lat": item.get("lat") if item.get("lat") is not None else "",
            "lng": item.get("lng") if item.get("lng") is not None else "",
            "rating": item.get("rating") if item.get("rating") is not None else "",
            "reviewCount": item.get("reviewCount") or 0,
            "quality_score": item.get("quality_score") or 0.0,
            "placeId": item.get("placeId") or item.get("place_id") or "",
        })
    return buf.getvalue().encode("utf-8-sig"), f"vault_{tag}.csv", "text/csv; charset=utf-8"
