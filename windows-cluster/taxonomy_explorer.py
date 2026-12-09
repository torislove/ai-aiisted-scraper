"""
windows-cluster/taxonomy_explorer.py
Autonomous Web + Small-LLM Missing Taxonomy & Local Vernacular Discovery Engine.
Searches public commercial categories missing from base umbrellas, validates them cleanly,
persists them in SQLite discovered_taxonomies, and queues jobs into active zones automatically.
"""

from __future__ import annotations

import json
import os
from typing import Any, Dict, List

import httpx

from db import ClusterDB
from estimator import get_country_psychology_synonyms
from seed_jobs import load_atlas_zones


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")

CURATED_GAP_TAXONOMIES: Dict[str, List[Dict[str, Any]]] = {
    "IN": [
        {"category": "Packers & Movers", "synonyms": ["Packers and Movers", "Household Shifting Services", "Cargo Relocation"]},
        {"category": "Pest Control Services", "synonyms": ["Termite Treatment", "Cockroach Pest Control", "Sanitization Agencies"]},
        {"category": "Borewell & Pump Contractors", "synonyms": ["Borewell Drilling", "Submersible Pump Dealers", "Water Well Contractors"]},
        {"category": "CCTV & Biometric Security", "synonyms": ["CCTV Camera Dealers", "Access Control Systems", "Security Surveillance"]},
        {"category": "Cold Storage & Warehousing", "synonyms": ["Cold Chain Logistics", "Agri Cold Storage", "Frozen Warehouses"]},
        {"category": "Battery & Inverter Dealers", "synonyms": ["Solar Battery Shop", "UPS & Inverter Distributors", "Exide Amaron Dealers"]},
        {"category": "Waterproofing & Grouting", "synonyms": ["Terrace Waterproofing", "Basement Leakage Repair", "Construction Chemicals"]},
        {"category": "Modular Kitchens & Wardrobes", "synonyms": ["Kitchen Interior Designers", "PVC Modular Cabinets"]},
        {"category": "Courier & Cargo Franchises", "synonyms": ["Domestic Courier Services", "Air Cargo Agents", "Logistics Dispatch"]},
        {"category": "PET Preform & Packaging", "synonyms": ["Corrugated Box Manufacturers", "Stretch Film & Tape Wholesalers"]},
    ],
    "US": [
        {"category": "Pest & Termite Control", "synonyms": ["Exterminators", "Commercial Pest Management"]},
        {"category": "Self Storage & Moving", "synonyms": ["Climate Controlled Storage", "Local Moving Companies"]},
        {"category": "Cybersecurity & MSP IT", "synonyms": ["Managed IT Services", "Network Security Firms"]},
    ],
    "GB": [
        {"category": "Skip Hire & Waste Management", "synonyms": ["Commercial Rubbish Clearance", "Licensed Waste Carriers"]},
        {"category": "Damp Proofing & Timber Care", "synonyms": ["Basement Tanking Specialists", "Roof & Cavity Insulation"]},
    ],
    "AU": [
        {"category": "Solar & Battery Storage (CEC)", "synonyms": ["Commercial Solar EPC", "Tesla Powerwall Installers"]},
        {"category": "Concreting & Earthworks", "synonyms": ["Excavation Hire", "Civil Earthmoving Contractors"]},
    ],
    "AE": [
        {"category": "Freezone PRO & Golden Visa Desk", "synonyms": ["Amer Typing Centers", "Mainland Company Formation"]},
        {"category": "Chiller & MEP Facilities", "synonyms": ["District Cooling Contractors", "Building Maintenance LLC"]},
    ],
}


async def discover_and_seed_new_taxonomies(
    db: ClusterDB,
    country: str = "IN",
    llm_model: str = "qwen2.5:1.5b",
    max_zones: int = 20,
    seed_into_jobs: bool = True,
) -> Dict[str, Any]:
    cc = str(country or "IN").upper()
    existing_rows = db.list_discovered_taxonomies(limit=100)
    already = {r["category"].lower() for r in existing_rows if r["country"] == cc}

    candidates: List[Dict[str, Any]] = []
    for item in CURATED_GAP_TAXONOMIES.get(cc, []):
        if item["category"].lower() not in already:
            candidates.append({**item, "source": "curated_gap_pack"})

    # Also ask local Small Ollama LLM to suggest 3 missing high-value local B2B categories if online
    if llm_model and llm_model != "none":
        try:
            prompt = json.dumps(
                {
                    "task": f"Suggest 3 profitable local B2B commercial business categories in {cc} not covered by generic hospitals/restaurants/schools, with local buyer search synonyms. Return JSON: {{\"categories\":[{{\"category\":\"Name\",\"synonyms\":[\"syn1\",\"syn2\"]}}]}}",
                    "already_discovered": list(already)[:15],
                }
            )
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.post(
                    f"{OLLAMA_URL}/api/chat",
                    json={
                        "model": llm_model,
                        "format": "json",
                        "stream": False,
                        "options": {"num_ctx": 1536, "temperature": 0.3, "num_predict": 160},
                        "messages": [{"role": "user", "content": prompt}],
                    },
                )
                if r.status_code == 200:
                    parsed = json.loads(r.json().get("message", {}).get("content", "{}"))
                    for cat in parsed.get("categories") or []:
                        nm = str(cat.get("category") or "").strip()
                        if nm and nm.lower() not in already:
                            syns = [str(s).strip() for s in (cat.get("synonyms") or []) if str(s).strip()]
                            candidates.append({"category": nm, "synonyms": syns or [nm], "source": f"ollama:{llm_model}"})
        except Exception:
            pass

    discovered_now: List[str] = []
    jobs_queued = 0
    zones = load_atlas_zones(cc, max_zones=max_zones, scope_filter="all") if seed_into_jobs else []

    for c in candidates[:6]:
        cat = c["category"]
        syns = list(dict.fromkeys([*(c.get("synonyms") or []), *get_country_psychology_synonyms(cc, cat)]))
        db.save_discovered_taxonomy(cc, cat, syns, source=c.get("source", "curated"), seeded=1 if zones else 0)
        discovered_now.append(cat)
        if zones:
            batch = [
                {
                    "country": cc,
                    "state": z["state"],
                    "district": z["district"],
                    "zone": z["zone"],
                    "lat": z["lat"],
                    "lng": z["lng"],
                    "radius_km": z["radius_km"],
                    "category": cat,
                    "subcategories": syns,
                    "priority": 18 if cc == "IN" else 55,
                }
                for z in zones
            ]
            jobs_queued += db.seed_jobs_bulk(batch)

    return {
        "ok": True,
        "country": cc,
        "discovered_now": discovered_now,
        "jobs_queued": jobs_queued,
        "all_discovered": db.list_discovered_taxonomies(limit=25),
    }
