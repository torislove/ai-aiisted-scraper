"""
windows-cluster/planner.py
Autonomous India-First -> Global 11 Scrape Execution Roadmap & Priority Dispatcher.
Tells you clearly WHERE scraping starts, WHY, WHICH engines run, and lets you prioritize
any Umbrella (e.g. Software & Technology, Hospitals, Contractors) into key cities immediately.
"""

from __future__ import annotations

from typing import Any, Dict, List

from db import ClusterDB, make_job_id
from seed_jobs import load_atlas_zones


INDIA_PRIORITY_TECH_AND_METRO_HUBS = [
    ("Bengaluru", "Karnataka", 12.9716, 77.5946),
    ("Hyderabad", "Telangana", 17.3850, 78.4867),
    ("Chennai", "Tamil Nadu", 13.0827, 80.2707),
    ("Pune", "Maharashtra", 18.5204, 73.8567),
    ("Mumbai", "Maharashtra", 19.0760, 72.8777),
    ("New Delhi", "Delhi", 28.6139, 77.2090),
    ("Gurugram", "Haryana", 28.4595, 77.0266),
    ("Noida", "Uttar Pradesh", 28.5355, 77.3910),
    ("Ahmedabad", "Gujarat", 23.0225, 72.5714),
    ("Kolkata", "West Bengal", 22.5726, 88.3639),
    ("Guntur", "Andhra Pradesh", 16.3067, 80.4365),
    ("Vijayawada", "Andhra Pradesh", 16.5062, 80.6480),
]


def get_scrape_roadmap(db: ClusterDB) -> Dict[str, Any]:
    geo_sum = db.get_geo_universe_summary()
    summary = db.get_summary()
    countries = {c["country"]: c for c in summary.get("countries") or []}
    in_stats = countries.get("IN", {})
    in_done = int(in_stats.get("completed_jobs") or 0)
    in_tot = int(in_stats.get("total_jobs") or 0)

    waves = [
        {
            "wave": 1,
            "name": "India Tier-1 Business & Software Corridors",
            "status": "active" if in_stats.get("running_jobs", 0) > 0 or in_done > 0 else "ready",
            "targets": "Bengaluru, Hyderabad, Delhi NCR, Gurugram, Noida, Mumbai, Pune, Chennai, Ahmedabad, Kolkata, Guntur, Vijayawada",
            "engines": "Gosom + GMap Direct + 4-Quadrant Micro-Grid + JustDial + Sulekha + IndiaMART + SERP + Contact Enrich",
            "why": "Highest commercial B2B density (Software Companies, Hospitals, Factories, Suppliers) with rapid multi-engine email/phone capture.",
            "progress": f"{in_done} / {in_tot} queued jobs done ({in_stats.get('job_leads', 0)} leads)",
        },
        {
            "wave": 2,
            "name": "All 844 Indian Districts & 103,844 Urban Atlas Zones",
            "status": "queued" if in_tot > 0 else "planned",
            "targets": "36 States & Union Territories -> Every District HQ & Municipal Ward",
            "engines": "All 8 India Engines + Buyer Psychology Native Terms",
            "why": "Captures Tier-2 & Tier-3 regional merchants, clinics, distributors, and dealers outside top metros.",
            "progress": "Covered across IN atlas zones",
        },
        {
            "wave": 3,
            "name": "All 555,734 Indian Villages via 6,500+ Rural Mandal Envelopes",
            "status": "ready",
            "targets": "Rural Mandals, Talukas & PIN Hubs across all 36 States",
            "engines": "OSM Commercial POI + JustDial Town Hubs + SERP + Google Maps 9km Mandal Sweep",
            "why": "Covers 100% of India's rural geography cleanly without wasting millions of empty village loops.",
            "progress": f"{geo_sum.get('total_places_covered', 0):,} places mapped",
        },
        {
            "wave": 4,
            "name": "Global Sovereign Markets (US -> UK -> AU -> AE -> Global 11)",
            "status": "standby",
            "targets": "145k US Zones + 32k UK Zones + 22k AU Zones + 5.7k UAE Zones + CA/DE/FR/IE/NZ/SG",
            "engines": "NPPES (US Doctors), YellowPages TLS, Yell/HotDoc/Okadoc, GMap Micro-Grid & OSM",
            "why": "High-ticket international B2B markets once Indian primary hubs are rolling.",
            "progress": f"{sum(int(c.get('job_leads') or 0) for k, c in countries.items() if k != 'IN')} non-IN leads",
        },
    ]
    return {"ok": True, "waves": waves, "geo_hubs": geo_sum.get("total_hubs", 0)}


def prioritize_umbrella_wave(db: ClusterDB, umbrella: str = "Software & Technology", country: str = "IN", max_cities: int = 12) -> Dict[str, Any]:
    tree = db.get_structured_taxonomy_tree()
    target_u = next(
        (u for u in tree["umbrellas"] if umbrella.lower() in u["umbrella"].lower()),
        None,
    )
    queries: List[str] = []
    if target_u:
        for su in target_u["sub_umbrellas"]:
            for it in su["items"][:4]:
                queries.append(it["sub_category"])
    if not queries:
        queries = [
            "Software Development Companies",
            "SaaS & Cloud Computing Companies",
            "Mobile App Development Agencies",
            "Cybersecurity & IT Consulting",
            "AI & Data Analytics Startups",
        ]

    cc = country.upper()
    batch: List[Dict[str, Any]] = []
    if cc == "IN":
        for idx, (city, state, lat, lng) in enumerate(INDIA_PRIORITY_TECH_AND_METRO_HUBS[:max_cities]):
            for q_idx, q in enumerate(queries[:6]):
                batch.append(
                    {
                        "id": make_job_id("IN", state, city, q),
                        "country": "IN",
                        "state": state,
                        "district": city,
                        "zone": city,
                        "lat": lat,
                        "lng": lng,
                        "radius_km": 4.0,
                        "category": q,
                        "subcategories": queries[:8],
                        "priority": 1 + idx + q_idx,
                    }
                )
    else:
        for idx, z in enumerate(load_atlas_zones(cc, max_zones=max_cities)):
            for q_idx, q in enumerate(queries[:5]):
                batch.append(
                    {
                        "id": make_job_id(cc, z["state"], z["zone"], q),
                        "country": cc,
                        "state": z["state"],
                        "district": z["district"],
                        "zone": z["zone"],
                        "lat": z["lat"],
                        "lng": z["lng"],
                        "radius_km": z["radius_km"],
                        "category": q,
                        "subcategories": queries[:8],
                        "priority": 2 + idx + q_idx,
                    }
                )
    inserted = db.seed_jobs_bulk(batch)
    return {"ok": True, "umbrella": target_u["umbrella"] if target_u else umbrella, "country": cc, "queries": queries[:6], "inserted_priority_jobs": inserted}
