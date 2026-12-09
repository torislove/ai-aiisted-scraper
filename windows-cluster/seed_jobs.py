"""
windows-cluster/seed_jobs.py
Deterministic All-Country & All-Taxonomy Job Seeder.
Reads existing atlases (../server/data/atlas/*.json.gz) and taxonomies (../server/src/taxonomy/umbrellas.js)
without modifying any existing repo files.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from db import ClusterDB, make_job_id


REPO_ROOT = Path(__file__).resolve().parent.parent
ATLAS_DIR = REPO_ROOT / "server" / "data" / "atlas"
UMBRELLAS_JS = REPO_ROOT / "server" / "src" / "taxonomy" / "umbrellas.js"

COUNTRY_PRIORITY = {
    "IN": 10,
    "US": 20,
    "GB": 30,
    "AU": 40,
    "AE": 50,
    "CA": 60,
    "DE": 70,
    "FR": 80,
    "IE": 90,
    "NZ": 100,
    "SG": 110,
}

FALLBACK_CATEGORIES = [
    "Hospitals", "Clinics & Doctors", "Dental Clinics", "Schools", "Colleges & Universities",
    "Contractors & Plumbers", "Lawyers & Law Firms", "Restaurants & Cafes", "Hotels & Resorts",
    "Automotive Repair", "Salons & Wellness", "Real Estate", "Accountants & Tax",
    "Manufacturing", "Wholesalers & Distributors", "Pharmacies & Chemists",
    "Diagnostic Labs", "IT & Software", "Logistics & Transport", "Fitness & Gyms",
    "Veterinary & Pet Care", "Grocery & Supermarkets",
]


def load_country_taxonomies(countries: List[str]) -> Dict[str, List[Dict[str, Any]]]:
    """Extracts localized umbrellas & subcategories via read-only Node inspection."""
    script = r"""
const { UMBRELLA_REGISTRY, resolveUmbrella } = require(process.argv[1]);
const countries = JSON.parse(process.argv[2]);
const out = {};
for (const cc of countries) {
  const list = [];
  for (const item of UMBRELLA_REGISTRY) {
    const resolved = resolveUmbrella(item.key, cc);
    list.push({
      category: item.label ? item.label.replace(/\s*\(.*?\)\s*$/, '').trim() : item.key,
      key: item.key,
      subcategories: (resolved && Array.isArray(resolved.subvectors)) ? resolved.subvectors : []
    });
  }
  out[cc] = list;
}
process.stdout.write(JSON.stringify(out));
"""
    try:
        res = subprocess.run(
            ["node", "-e", script, str(UMBRELLAS_JS), json.dumps(countries)],
            capture_output=True,
            text=True,
            timeout=15,
            check=True,
        )
        parsed = json.loads(res.stdout)
        if isinstance(parsed, dict) and parsed:
            return parsed
    except Exception:
        pass
    return {
        cc: [{"category": c, "key": c.lower(), "subcategories": [c]} for c in FALLBACK_CATEGORIES]
        for cc in countries
    }


def load_atlas_zones(
    country: str,
    max_zones: int = 0,
    scope_filter: str = "all",
) -> List[Dict[str, Any]]:
    atlas_path = ATLAS_DIR / f"{country.upper()}_zones.json.gz"
    if not atlas_path.exists():
        return []
    with gzip.open(atlas_path, "rt", encoding="utf-8") as fh:
        data = json.load(fh)
    entries = data.get("entries") or {}

    # Prefer city -> district -> state ordering so key metros scrape first
    scope_rank = {"city": 0, "district": 1, "state": 2}
    ordered_items = sorted(
        entries.values(),
        key=lambda e: (scope_rank.get(str(e.get("scope") or "city"), 3), -len(e.get("zones") or [])),
    )

    seen_zones: set[Tuple[str, str]] = set()
    rows: List[Dict[str, Any]] = []
    for entry in ordered_items:
        sc = str(entry.get("scope") or "city").lower()
        if scope_filter != "all" and sc != scope_filter:
            continue
        state = str(entry.get("stateName") or entry.get("locationName") or country).strip()
        district = str(entry.get("districtName") or entry.get("locationName") or "").strip()
        for z in entry.get("zones") or []:
            zname = str(z.get("name") or "").strip()
            if not zname:
                continue
            dedup_key = (state.lower(), zname.lower())
            if dedup_key in seen_zones:
                continue
            seen_zones.add(dedup_key)
            rows.append(
                {
                    "country": country.upper(),
                    "state": state,
                    "district": district,
                    "zone": zname,
                    "lat": float(z.get("lat") or 0.0),
                    "lng": float(z.get("lng") or 0.0),
                    "radius_km": float(z.get("radiusKm") or 3.0),
                }
            )
            if max_zones > 0 and len(rows) >= max_zones:
                return rows
    return rows


def seed_cluster_jobs(
    db: ClusterDB,
    countries: Optional[List[str]] = None,
    max_zones_per_country: int = 120,
    max_categories: int = 0,
    scope: str = "all",
    chunk_size: int = 2000,
) -> Dict[str, Any]:
    target_countries = [c.strip().upper() for c in (countries or ["IN", "US", "GB", "AU", "AE"]) if c.strip()]
    tax_map = load_country_taxonomies(target_countries)
    inserted_total = 0
    candidate_total = 0
    per_country: Dict[str, int] = {}

    for cc in target_countries:
        zones = load_atlas_zones(cc, max_zones=max_zones_per_country, scope_filter=scope)
        cats = tax_map.get(cc) or tax_map.get("IN") or []
        if max_categories > 0:
            cats = cats[:max_categories]
        prio_base = COUNTRY_PRIORITY.get(cc, 200)
        batch: List[Dict[str, Any]] = []
        c_inserted = 0

        for cat_idx, citem in enumerate(cats):
            cat_name = citem["category"]
            subs = citem.get("subcategories") or []
            for z_idx, z in enumerate(zones):
                candidate_total += 1
                batch.append(
                    {
                        "id": make_job_id(cc, z["state"], z["zone"], cat_name),
                        "country": cc,
                        "state": z["state"],
                        "district": z["district"],
                        "zone": z["zone"],
                        "lat": z["lat"],
                        "lng": z["lng"],
                        "radius_km": z["radius_km"],
                        "category": cat_name,
                        "subcategories": subs,
                        "priority": prio_base + (z_idx % 20) + cat_idx,
                    }
                )
                if len(batch) >= chunk_size:
                    added = db.seed_jobs_bulk(batch)
                    c_inserted += added
                    inserted_total += added
                    batch.clear()

        if batch:
            added = db.seed_jobs_bulk(batch)
            c_inserted += added
            inserted_total += added
        per_country[cc] = c_inserted

    return {
        "ok": True,
        "countries": target_countries,
        "candidates_scanned": candidate_total,
        "inserted_new_jobs": inserted_total,
        "per_country": per_country,
    }


MANDAL_RURAL_ESSENTIALS = [
    ("Hospitals & Nursing Homes", ["Hospital", "Nursing Home", "Polyclinic", "Medical Hall"]),
    ("Clinics & Doctors", ["Doctor Clinic", "General Physician", "Dental Clinic"]),
    ("Pharmacies & Chemists", ["Medical Store", "Chemist", "Surgical Store"]),
    ("Contractors & Hardware", ["Hardware Store", "Sanitaryware & Tiles", "Borewell Contractor", "Cement & Steel"]),
    ("Grocery & Kirana Stores", ["Kirana & Provision Store", "Supermarket", "Dairy"]),
    ("Schools & Colleges", ["High School", "Junior College", "CBSE School"]),
    ("Agriculture & Veterinary", ["Fertilizer & Seeds", "Tractor Showroom", "Veterinary Clinic", "Rice Mill"]),
]


def seed_indian_mandal_jobs(
    db: ClusterDB,
    state: str = "",
    max_mandals: int = 120,
    chunk_size: int = 2000,
) -> Dict[str, Any]:
    """Queues Mandal/Village Hub envelopes from geo_universe across every Indian State."""
    hubs = db.fetch_geo_mandals(country="IN", state=state, limit=max_mandals)
    if not hubs:
        return {"ok": False, "inserted_new_jobs": 0, "mandals_queued": 0, "note": "Run Pre-Train AI first to populate geo_universe."}

    batch: List[Dict[str, Any]] = []
    inserted = 0
    for m_idx, hub in enumerate(hubs):
        for c_idx, (cat_name, subs) in enumerate(MANDAL_RURAL_ESSENTIALS):
            batch.append(
                {
                    "id": make_job_id("IN", hub["state"], hub["mandal"], cat_name),
                    "country": "IN",
                    "state": hub["state"],
                    "district": hub["district"],
                    "zone": hub["mandal"],
                    "lat": hub["lat"],
                    "lng": hub["lng"],
                    "radius_km": hub.get("radius_km") or 9.0,
                    "category": cat_name,
                    "subcategories": subs,
                    "priority": 35 + (m_idx % 25) + c_idx,
                }
            )
            if len(batch) >= chunk_size:
                inserted += db.seed_jobs_bulk(batch)
                batch.clear()
    if batch:
        inserted += db.seed_jobs_bulk(batch)
    return {"ok": True, "state_filter": state or "ALL_INDIA", "mandals_queued": len(hubs), "inserted_new_jobs": inserted}


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed deterministic Country -> State -> Zone -> Category jobs.")
    parser.add_argument("--db", default=os.getenv("DB_PATH", "data/cluster_node_1.db"))
    parser.add_argument("--countries", default="IN,US,GB,AU,AE", help="Comma-separated ISO2 codes or ALL")
    parser.add_argument("--max-zones", type=int, default=120, help="Zones per country (0 = ALL zones in atlas)")
    parser.add_argument("--max-categories", type=int, default=0, help="Categories per country (0 = ALL umbrellas)")
    parser.add_argument("--scope", default="all", choices=["all", "city", "district"])
    parser.add_argument("--include-mandals", action="store_true", help="Also seed Indian rural Mandal/Village hubs")
    args = parser.parse_args()

    if args.countries.strip().upper() == "ALL":
        countries = list(COUNTRY_PRIORITY.keys())
    else:
        countries = [c.strip().upper() for c in args.countries.split(",") if c.strip()]

    db = ClusterDB(args.db)
    try:
        result = seed_cluster_jobs(
            db,
            countries=countries,
            max_zones_per_country=args.max_zones,
            max_categories=args.max_categories,
            scope=args.scope,
        )
        if args.include_mandals:
            result["mandals"] = seed_indian_mandal_jobs(db, max_mandals=args.max_zones or 250)
        print(json.dumps(result, indent=2))
    finally:
        db.close()


if __name__ == "__main__":
    main()
