"""
windows-cluster/state_campaign.py
Autonomous State-by-State -> City-by-City -> Mandal Completion Loop.
Locks onto ONE priority Indian state at a time, queues ALL Cities, Districts & Rural Mandals
with Wildcard All-Business + Full Google Business Categories sweeps, and automatically unlocks
the next State once completeness finishes.
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path
from typing import Any, Dict, List

from db import ClusterDB, make_job_id
from google_categories import (
    classify_category_tier,
    get_universal_sweep_queries,
    is_foreign_specialist_noise,
    sync_all_google_categories_to_tree,
)


REPO_ROOT = Path(__file__).resolve().parent.parent
ATLAS_DIR = REPO_ROOT / "server" / "data" / "atlas"
_ATLAS_CACHE: Dict[str, List[Dict[str, Any]]] = {}

INDIA_STATE_PRIORITY_ORDER = [
    "Andhra Pradesh",
    "Telangana",
    "Karnataka",
    "Delhi",
    "Maharashtra",
    "Tamil Nadu",
    "Gujarat",
    "Uttar Pradesh",
    "Rajasthan",
    "West Bengal",
    "Kerala",
    "Haryana",
    "Punjab",
    "Madhya Pradesh",
    "Odisha",
    "Bihar",
    "Assam",
    "Jharkhand",
    "Chhattisgarh",
    "Uttarakhand",
    "Goa",
]

STATE_FALLBACK_HUBS: Dict[str, List[Dict[str, Any]]] = {
    "Andhra Pradesh": [
        {"district": "Guntur", "zone": "Guntur", "lat": 16.3067, "lng": 80.4365, "radius_km": 6.0},
        {"district": "Vijayawada", "zone": "Vijayawada", "lat": 16.5062, "lng": 80.6480, "radius_km": 6.0},
        {"district": "Visakhapatnam", "zone": "Visakhapatnam", "lat": 17.6868, "lng": 83.2185, "radius_km": 7.0},
        {"district": "Tirupati", "zone": "Tirupati", "lat": 13.6288, "lng": 79.4192, "radius_km": 5.0},
        {"district": "Rajahmundry", "zone": "Rajahmundry", "lat": 17.0005, "lng": 81.8040, "radius_km": 5.0},
        {"district": "Kakinada", "zone": "Kakinada", "lat": 16.9891, "lng": 82.2475, "radius_km": 5.0},
        {"district": "Nellore", "zone": "Nellore", "lat": 14.4426, "lng": 79.9865, "radius_km": 5.0},
        {"district": "Kurnool", "zone": "Kurnool", "lat": 15.8281, "lng": 78.0373, "radius_km": 5.0},
    ],
    "Telangana": [
        {"district": "Hyderabad", "zone": "HITEC City & Madhapur", "lat": 17.4435, "lng": 78.3772, "radius_km": 6.0},
        {"district": "Hyderabad", "zone": "Secunderabad", "lat": 17.4399, "lng": 78.4983, "radius_km": 6.0},
        {"district": "Warangal", "zone": "Warangal", "lat": 17.9689, "lng": 79.5941, "radius_km": 5.0},
        {"district": "Karimnagar", "zone": "Karimnagar", "lat": 18.4386, "lng": 79.1288, "radius_km": 5.0},
        {"district": "Nizamabad", "zone": "Nizamabad", "lat": 18.6725, "lng": 78.0941, "radius_km": 5.0},
    ],
    "Karnataka": [
        {"district": "Bengaluru", "zone": "Koramangala & Whitefield", "lat": 12.9716, "lng": 77.5946, "radius_km": 7.0},
        {"district": "Mysuru", "zone": "Mysuru", "lat": 12.2958, "lng": 76.6394, "radius_km": 5.0},
        {"district": "Hubballi", "zone": "Hubballi-Dharwad", "lat": 15.3647, "lng": 75.1240, "radius_km": 5.0},
        {"district": "Mangaluru", "zone": "Mangaluru", "lat": 12.9141, "lng": 74.8560, "radius_km": 5.0},
    ],
    "Delhi": [
        {"district": "New Delhi", "zone": "Connaught Place & Central Delhi", "lat": 28.6139, "lng": 77.2090, "radius_km": 6.0},
        {"district": "South Delhi", "zone": "Okhla & Nehru Place", "lat": 28.5494, "lng": 77.2519, "radius_km": 6.0},
    ],
    "Maharashtra": [
        {"district": "Mumbai", "zone": "Andheri & BKC", "lat": 19.0760, "lng": 72.8777, "radius_km": 7.0},
        {"district": "Pune", "zone": "Hinjewadi & Pune Central", "lat": 18.5204, "lng": 73.8567, "radius_km": 7.0},
        {"district": "Nagpur", "zone": "Nagpur", "lat": 21.1458, "lng": 79.0882, "radius_km": 6.0},
        {"district": "Nashik", "zone": "Nashik", "lat": 19.9975, "lng": 73.7898, "radius_km": 5.0},
    ],
    "Tamil Nadu": [
        {"district": "Chennai", "zone": "OMR & Guindy", "lat": 13.0827, "lng": 80.2707, "radius_km": 7.0},
        {"district": "Coimbatore", "zone": "Coimbatore", "lat": 11.0168, "lng": 76.9558, "radius_km": 6.0},
        {"district": "Madurai", "zone": "Madurai", "lat": 9.9252, "lng": 78.1198, "radius_km": 5.0},
    ],
}


def init_india_state_campaigns(db: ClusterDB) -> List[Dict[str, Any]]:
    rows = [
        {"country": "IN", "state_name": st, "wave_order": i + 1, "status": "pending"}
        for i, st in enumerate(INDIA_STATE_PRIORITY_ORDER)
    ]
    db.upsert_state_campaigns(rows)
    return db.get_state_campaigns("IN")


def _load_zones_for_state(db: ClusterDB, country: str, state_name: str, max_zones: int = 30) -> List[Dict[str, Any]]:
    cc = country.upper()
    out: List[Dict[str, Any]] = []
    seen = set()

    # 1) Exact hubs from geo_universe (includes 555k Indian villages rolled up to mandals & cities)
    try:
        with db._lock:
            rows = db._conn.execute(
                """
                SELECT state, district, mandal, lat, lng, radius_km
                FROM geo_universe
                WHERE country = ? AND LOWER(state) = LOWER(?)
                LIMIT ?
                """,
                (cc, state_name, max_zones * 2),
            ).fetchall()
        for r in rows:
            zname = (r["mandal"] or r["district"] or "").strip()
            if not zname or zname.lower() == state_name.lower() or zname.lower() in seen:
                continue
            seen.add(zname.lower())
            out.append(
                {
                    "state": r["state"],
                    "district": r["district"] or zname,
                    "zone": zname,
                    "lat": float(r["lat"] or 0.0),
                    "lng": float(r["lng"] or 0.0),
                    "radius_km": float(r["radius_km"] or 5.0),
                }
            )
    except Exception:
        pass

    # 2) Direct Atlas zones matching state_name (cached once per country)
    atlas_file = ATLAS_DIR / f"{cc.lower()}.json.gz"
    if atlas_file.exists() and len(out) < max_zones:
        try:
            items = _ATLAS_CACHE.get(cc)
            if items is None:
                with gzip.open(atlas_file, "rt", encoding="utf-8") as fh:
                    items = json.load(fh)
                _ATLAS_CACHE[cc] = items
            for item in items:
                st = str(item.get("stateName") or item.get("state") or item.get("region") or "").strip()
                if state_name.lower() not in st.lower():
                    continue
                zn = str(item.get("name") or item.get("zone") or "").strip()
                if not zn or zn.lower() == state_name.lower() or zn.lower() in seen:
                    continue
                seen.add(zn.lower())
                out.append(
                    {
                        "state": state_name,
                        "district": str(item.get("district") or item.get("city") or zn),
                        "zone": zn,
                        "lat": float(item.get("lat") or 0.0),
                        "lng": float(item.get("lng") or 0.0),
                        "radius_km": float(item.get("radiusKm") or 4.5),
                    }
                )
                if len(out) >= max_zones:
                    break
        except Exception:
            pass

    # 3) Curated fallback city corridors inside that State
    for fb in STATE_FALLBACK_HUBS.get(state_name, []):
        if fb["zone"].lower() not in seen and len(out) < max_zones:
            seen.add(fb["zone"].lower())
            out.append({"state": state_name, **fb})

    if not out:
        out.append({"state": state_name, "district": state_name, "zone": f"{state_name} Central", "lat": 20.5, "lng": 78.9, "radius_km": 8.0})
    return out[:max_zones]


def _collect_all_tree_sweep_queries(
    db: ClusterDB,
    max_categories: int = 0,
    country: str = "IN",
) -> List[Dict[str, Any]]:
    """
    Collects ALL categories strictly ordered into 4 Priority Tiers across every PC:
      Tier 1: ALL Event-Related Categories FIRST
      Tier 2: ALL Hospitals, Clinics, Diagnostics & Medical Care SECOND
      Tier 3: High-Value Commercial & Licensed Professionals THIRD
      Tier 4: All-Business Wildcards & Remaining Long-Tail Sectors FOURTH
    Filters foreign-language duplicates (e.g., German/French) on non-DE/FR waves.
    """
    out: List[Dict[str, Any]] = []
    seen = set()

    for w in get_universal_sweep_queries(include_wildcard=True, max_categories=0):
        cat = str(w.get("category") or "").strip()
        if not cat or cat.lower() in seen or is_foreign_specialist_noise(cat, country):
            continue
        seen.add(cat.lower())
        tier = classify_category_tier(cat)
        out.append({"category": cat, "subcategories": w.get("subcategories") or [cat], "priority": tier, "tier": tier})

    tree = db.get_structured_taxonomy_tree()
    for u in tree.get("umbrellas") or []:
        u_name = u["umbrella"]
        for su in u.get("sub_umbrellas") or []:
            for it in su.get("items") or []:
                cat = str(it.get("sub_category") or "").strip()
                if not cat or cat.isdigit() or cat.lower() in seen or is_foreign_specialist_noise(cat, country):
                    continue
                seen.add(cat.lower())
                syns = it.get("synonyms") or [cat]
                tier = classify_category_tier(cat, u_name)
                out.append({"category": cat, "subcategories": syns, "priority": tier, "tier": tier})

    out.sort(key=lambda x: (int(x.get("tier") or 4), x["category"]))
    if max_categories > 0:
        return out[:max_categories]
    return out


def get_state_category_breakdown(db: ClusterDB, country: str, state_name: str) -> Dict[str, Any]:
    cc = str(country or "IN").upper()
    with db._lock:
        rows = db._conn.execute(
            """
            SELECT category,
                   COUNT(*) AS zones_total,
                   SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS zones_done,
                   SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) AS zones_running,
                   SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS zones_pending,
                   SUM(leads_found) AS leads
            FROM scrape_jobs
            WHERE country = ? AND LOWER(state) = LOWER(?)
            GROUP BY category
            ORDER BY zones_running DESC, leads DESC, zones_pending DESC
            """,
            (cc, state_name),
        ).fetchall()
    cats = []
    tier_summary = {
        1: {"tier": 1, "label": "Events, Weddings & Occasions", "total": 0, "done": 0, "running": 0, "pending": 0, "leads": 0},
        2: {"tier": 2, "label": "Hospitals, Clinics & Medical", "total": 0, "done": 0, "running": 0, "pending": 0, "leads": 0},
        3: {"tier": 3, "label": "High-Value Commercial & Pro", "total": 0, "done": 0, "running": 0, "pending": 0, "leads": 0},
        4: {"tier": 4, "label": "Wildcards & Other Sectors", "total": 0, "done": 0, "running": 0, "pending": 0, "leads": 0},
    }
    for r in rows:
        d = dict(r)
        t = classify_category_tier(d["category"])
        d["tier"] = t
        cats.append(d)
        ts = tier_summary[t]
        ts["total"] += int(d["zones_total"] or 0)
        ts["done"] += int(d["zones_done"] or 0)
        ts["running"] += int(d["zones_running"] or 0)
        ts["pending"] += int(d["zones_pending"] or 0)
        ts["leads"] += int(d["leads"] or 0)
    return {
        "state": state_name,
        "categories_total": len(cats),
        "categories_running": [c["category"] for c in cats if c["zones_running"] > 0],
        "categories_completed": [c["category"] for c in cats if c["zones_done"] == c["zones_total"] and c["zones_total"] > 0],
        "tier_summary": [tier_summary[i] for i in (1, 2, 3, 4)],
        "top_categories": sorted(cats, key=lambda c: (c["tier"], -(c["zones_running"] or 0), -(c["leads"] or 0)))[:18],
    }


def start_state_sweep(
    db: ClusterDB,
    country: str = "IN",
    state_name: str = "Andhra Pradesh",
    include_all_google_categories: bool = True,
    max_zones: int = 20,
    max_categories: int = 0,
) -> Dict[str, Any]:
    """
    Locks the 4-PC cluster onto ONE State, syncs Wildcard All-Business + ALL 217+ Categories & Subcategories,
    and queues every District, City & Mandal hub in that State at Priority 1!
    """
    cc = country.upper()
    init_india_state_campaigns(db)
    sync_all_google_categories_to_tree(db)

    # Mark any previously active state in this country back to pending if interrupted, and activate chosen state
    campaigns = db.get_state_campaigns(cc)
    for c in campaigns:
        if c["status"] == "active" and c["state_name"].lower() != state_name.lower():
            db.update_state_campaign_progress(cc, c["state_name"], status="pending")
    db.upsert_state_campaigns([{"country": cc, "state_name": state_name, "wave_order": 0, "status": "active"}])
    db.update_state_campaign_progress(cc, state_name, status="active")

    zones = _load_zones_for_state(db, cc, state_name, max_zones=max_zones)
    if include_all_google_categories:
        queries = _collect_all_tree_sweep_queries(db, max_categories=max_categories, country=cc)
    else:
        queries = get_universal_sweep_queries(include_wildcard=True, max_categories=8)

    # Tier-First -> Sequential Zone-by-Zone + Adaptive Hub Density Pruning across ALL PCs:
    from adaptive_dispatch import classify_hub_density, should_dispatch_category

    db.set_meta(f"state_zone_cursor::{cc}::{state_name}", str(len(zones)))
    batch: List[Dict[str, Any]] = []
    pruned_skipped = 0
    for z_idx, z in enumerate(zones):
        hub_tier = classify_hub_density(z["zone"], district=z.get("district", ""))
        for q_idx, q in enumerate(queries):
            tier = int(q.get("tier") or classify_category_tier(q["category"]))
            if not should_dispatch_category(hub_tier, q["category"], priority=tier):
                pruned_skipped += 1
                continue
            batch.append(
                {
                    "id": make_job_id(cc, z["state"], z["zone"], q["category"]),
                    "country": cc,
                    "state": z["state"],
                    "district": z["district"],
                    "zone": z["zone"],
                    "lat": z["lat"],
                    "lng": z["lng"],
                    "radius_km": z["radius_km"],
                    "category": q["category"],
                    "subcategories": q["subcategories"],
                    "priority": ((tier - 1) * 10_000_000) + (z_idx * 1000) + q_idx + 1,
                }
            )
    inserted = db.seed_jobs_bulk(batch)
    deferred = db.defer_other_states_pending(state_name, cc)
    return {
        "ok": True,
        "country": cc,
        "active_state": state_name,
        "zones_targeted": len(zones),
        "categories_per_zone": len(queries),
        "pruned_empty_categories": pruned_skipped,
        "inserted_jobs": inserted,
        "deferred_other_state_jobs": deferred,
        "campaigns": db.get_state_campaigns(cc),
        "category_breakdown": get_state_category_breakdown(db, cc, state_name),
    }


def ensure_state_next_batch(
    db: ClusterDB,
    state_name: str,
    country: str = "IN",
    batch_zones: int = 2,
) -> int:
    """
    Feeds next sequential Zone-by-Zone waves (every Category & Subcategory per Zone)
    for `state_name` whenever pending jobs drop low, keeping SQLite fast & complete.
    """
    cc = country.upper()
    with db._lock:
        cur_tier_row = db._conn.execute(
            """
            SELECT MIN(
                CASE
                    WHEN priority < 10000000 THEN 1
                    WHEN priority < 20000000 THEN 2
                    WHEN priority < 30000000 THEN 3
                    ELSE 4
                END
            ) FROM scrape_jobs WHERE country=? AND LOWER(state)=LOWER(?) AND status='pending'
            """,
            (cc, state_name),
        ).fetchone()[0]
        cur_tier = int(cur_tier_row or 1)
        lo = (cur_tier - 1) * 10_000_000
        hi = cur_tier * 10_000_000
        pend_in_tier = int(
            db._conn.execute(
                "SELECT COUNT(*) FROM scrape_jobs WHERE country=? AND LOWER(state)=LOWER(?) AND status='pending' AND priority >= ? AND priority < ?",
                (cc, state_name, lo, hi),
            ).fetchone()[0]
            or 0
        )
    if pend_in_tier >= 25:
        return 0

    all_zones = _load_zones_for_state(db, cc, state_name, max_zones=5000)
    cursor_key = f"state_zone_cursor::{cc}::{state_name}"
    cursor = int(db.get_meta(cursor_key, "0") or 0)
    if cursor <= 0 or cursor >= len(all_zones):
        return 0

    from adaptive_dispatch import classify_hub_density, should_dispatch_category

    nxt_zones = all_zones[cursor : cursor + max(1, int(batch_zones))]
    queries = _collect_all_tree_sweep_queries(db, max_categories=0, country=cc)
    batch: List[Dict[str, Any]] = []
    for offset, z in enumerate(nxt_zones):
        z_idx = cursor + offset
        hub_tier = classify_hub_density(z["zone"], district=z.get("district", ""))
        for q_idx, q in enumerate(queries):
            tier = int(q.get("tier") or classify_category_tier(q["category"]))
            if not should_dispatch_category(hub_tier, q["category"], priority=tier):
                continue
            batch.append(
                {
                    "id": make_job_id(cc, z["state"], z["zone"], q["category"]),
                    "country": cc,
                    "state": z["state"],
                    "district": z["district"],
                    "zone": z["zone"],
                    "lat": z["lat"],
                    "lng": z["lng"],
                    "radius_km": z["radius_km"],
                    "category": q["category"],
                    "subcategories": q["subcategories"],
                    "priority": ((tier - 1) * 10_000_000) + (z_idx * 1000) + q_idx + 1,
                }
            )
    db.set_meta(cursor_key, str(cursor + len(nxt_zones)))
    return db.seed_jobs_bulk(batch)


def assign_states_per_node(
    db: ClusterDB,
    online_node_ids: List[int],
    mode: str = "single_state",
    country: str = "IN",
) -> Dict[int, str]:
    """
    Deterministic State-Lock Router:
      - 'single_state': ALL PCs lock strictly onto the single active State (zero cross-state mixing).
      - 'one_state_per_pc': Each PC gets its own dedicated State (PC #1 -> State #1, PC #2 -> State #2, ...).
    """
    campaigns = db.get_state_campaigns(country)
    if not campaigns:
        campaigns = init_india_state_campaigns(db)
    active = next((c["state_name"] for c in campaigns if c["status"] == "active"), None)
    if not active:
        active = campaigns[0]["state_name"] if campaigns else "Andhra Pradesh"

    ordered_states = [active] + [
        c["state_name"]
        for c in campaigns
        if c["status"] != "completed" and c["state_name"].lower() != active.lower()
    ]
    clean_mode = str(mode or "single_state").strip().lower()
    mapping: Dict[int, str] = {}
    for idx, nid in enumerate(sorted(set(int(x) for x in online_node_ids))):
        if clean_mode == "one_state_per_pc" and idx < len(ordered_states):
            mapping[nid] = ordered_states[idx]
        else:
            mapping[nid] = active
    return mapping


def check_and_advance_state_campaign(db: ClusterDB, country: str = "IN") -> Dict[str, Any]:
    """Checks if active state sweep completed and auto-promotes the next State."""
    cc = country.upper()
    campaigns = db.get_state_campaigns(cc)
    active = next((c for c in campaigns if c["status"] == "active"), None)
    if not active:
        return {"advanced": False}

    tot = int(active.get("live_total_jobs") or 0)
    pend = int(active.get("live_pending_jobs") or 0)
    run = int(active.get("live_running_jobs") or 0)
    done = int(active.get("live_completed_jobs") or 0)
    leads = int(active.get("live_leads") or 0)

    db.update_state_campaign_progress(
        cc,
        active["state_name"],
        total_jobs=tot,
        completed_jobs=done,
        leads_extracted=leads,
        completeness_pct=float(active.get("completeness_pct") or 0.0),
    )

    if tot > 0 and pend == 0 and run == 0:
        db.update_state_campaign_progress(cc, active["state_name"], status="completed", completeness_pct=100.0)
        nxt = next((c for c in campaigns if c["status"] == "pending" and c["state_name"] != active["state_name"]), None)
        if nxt:
            res = start_state_sweep(db, country=cc, state_name=nxt["state_name"], include_all_google_categories=True, max_zones=16, max_categories=0)
            return {"advanced": True, "completed_state": active["state_name"], "next_state": nxt["state_name"], **res}
    return {"advanced": False, "active_state": active["state_name"]}
