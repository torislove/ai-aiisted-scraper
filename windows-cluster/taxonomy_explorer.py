"""
windows-cluster/taxonomy_explorer.py
Autonomous Web + Small-LLM 3-Tier Umbrella Taxonomy Builder & Internet Learning Engine.
Builds and maintains the structured hierarchy:
  Umbrella -> Sub-Umbrella -> Sub-Category (including deep Software & Technology coverage)
Researches Wikipedia OpenSearch + OpenStreetMap Taginfo + Ollama local brain for missing high-value B2B categories,
persists findings into `taxonomy_tree`, `discovered_taxonomies`, and `online_learning_log`.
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

# 3-Tier Canonical Structure: Umbrella -> Sub-Umbrella -> Sub-Categories
BASE_UMBRELLA_TREE: Dict[str, Dict[str, List[Dict[str, Any]]]] = {
    "Software & Technology": {
        "SaaS & Cloud Products": [
            {"sub_category": "B2B SaaS Product Companies", "synonyms": ["Cloud Software Product", "SaaS Startups", "Enterprise Cloud Platforms"]},
            {"sub_category": "CRM & Billing Platforms", "synonyms": ["Invoicing Software", "GST Accounting Software", "ERP SaaS"]},
            {"sub_category": "DevOps & Cloud Infrastructure", "synonyms": ["AWS AWS Partner", "Kubernetes Consulting", "Cloud Migration Firms"]},
        ],
        "Custom Software & App Development": [
            {"sub_category": "Software Development Companies", "synonyms": ["IT Companies", "Software House", "Custom Web Development"]},
            {"sub_category": "Mobile App Development Agencies", "synonyms": ["Android iOS App Developers", "Flutter React Native Studios"]},
            {"sub_category": "API & Systems Integrators", "synonyms": ["Enterprise Software Vendors", "Payment Gateway Integrators"]},
        ],
        "AI & Data Engineering": [
            {"sub_category": "AI & Machine Learning Startups", "synonyms": ["Generative AI Companies", "Computer Vision Firms", "LLM Engineering"]},
            {"sub_category": "Data Analytics & BI Consultancies", "synonyms": ["PowerBI Tableau Agencies", "Data Warehouse Engineers"]},
            {"sub_category": "RPA & Process Automation", "synonyms": ["Workflow Automation", "UiPath Partners"]},
        ],
        "Cybersecurity & SOC": [
            {"sub_category": "Cybersecurity & VAPT Firms", "synonyms": ["Penetration Testing", "Managed SOC Services", "ISO 27001 Auditors"]},
            {"sub_category": "Network Security & Firewall Vendors", "synonyms": ["Zero Trust Integrators", "Endpoint Security"]},
        ],
        "ERP / SAP / Zoho Consultants": [
            {"sub_category": "SAP & Oracle Implementation Partners", "synonyms": ["SAP Business One Dealers", "NetSuite Consultants"]},
            {"sub_category": "Zoho & Tally Prime Partners", "synonyms": ["Tally Certified Partners", "Zoho Authorized Resellers"]},
        ],
        "IT Staffing & Managed Services": [
            {"sub_category": "Managed IT & MSP Support", "synonyms": ["IT Infrastructure Support", "AMC Computer Networking"]},
            {"sub_category": "Tech Recruitment & RPO Agencies", "synonyms": ["IT Staffing Firms", "Software Hiring Agencies"]},
        ],
    },
    "Healthcare & Pharma": {
        "Hospitals & Clinics": [
            {"sub_category": "Multi-Speciality Hospitals", "synonyms": ["Nursing Homes", "Surgical Centers", "Super Speciality Hospitals"]},
            {"sub_category": "Dental & Orthodontic Clinics", "synonyms": ["Dental Implants", "Dentist", "Cosmetic Dentistry"]},
            {"sub_category": "Diagnostic & Pathology Labs", "synonyms": ["Blood Test Center", "MRI CT Scan", "Diagnostic Centre"]},
        ],
        "Pharma & Medical Supply": [
            {"sub_category": "Pharmaceutical Distributors", "synonyms": ["Wholesale Medical Agency", "Surgical Equipment Suppliers"]},
            {"sub_category": "Ayurveda & Wellness Clinics", "synonyms": ["Panchakarma Centers", "Herbal Medicine Manufacturers"]},
        ],
    },
    "Manufacturing & Industrial": {
        "Machinery & CNC Fabrication": [
            {"sub_category": "CNC & Precision Machining", "synonyms": ["Job Work Workshops", "VMC Turning Centers", "Tool & Die Makers"]},
            {"sub_category": "Industrial Packaging & Boxes", "synonyms": ["Corrugated Box Manufacturers", "PET Preform", "Stretch Film"]},
        ],
        "Electrical & Automation": [
            {"sub_category": "PLC & Industrial Control Panels", "synonyms": ["LT HT Panel Manufacturers", "Switchgear Suppliers"]},
            {"sub_category": "Pumps, Compressors & Motors", "synonyms": ["Submersible Pump Dealers", "Air Compressor Service"]},
        ],
    },
    "Renewable Solar & EV": {
        "Solar EPC & Storage": [
            {"sub_category": "Commercial Rooftop Solar EPC", "synonyms": ["Solar Panel Installers", "Industrial Solar Plants"]},
            {"sub_category": "Inverter & Lithium Battery Dealers", "synonyms": ["UPS Battery Wholesalers", "Solar Storage"]},
        ],
        "EV Charging & Mobility": [
            {"sub_category": "EV Charging Station Operators", "synonyms": ["DC Fast Charger Installers", "Electric Vehicle Dealerships"]},
        ],
    },
    "Construction & Real Estate": {
        "Contractors & Developers": [
            {"sub_category": "Civil & Turnkey Contractors", "synonyms": ["PEB Shed Builders", "Commercial Construction Firms"]},
            {"sub_category": "Waterproofing & Grouting Specialists", "synonyms": ["Terrace Waterproofing", "Construction Chemicals"]},
        ],
        "Architecture & Interiors": [
            {"sub_category": "Commercial Interior Designers", "synonyms": ["Turnkey Office Interiors", "Modular Kitchens"]},
            {"sub_category": "CCTV & Biometric Access Integrators", "synonyms": ["Surveillance Cameras", "Smart Building Security"]},
        ],
    },
    "Logistics & Cold Chain": {
        "Freight, Warehousing & 3PL": [
            {"sub_category": "Cold Storage & Agri Warehousing", "synonyms": ["Frozen Cold Chain", "Temperature Controlled Logistics"]},
            {"sub_category": "Packers, Movers & Cargo Agents", "synonyms": ["Air Freight Forwarders", "B2B Transport Fleet"]},
        ],
    },
    "Finance, Legal & CA": {
        "Chartered Accountants & Advisory": [
            {"sub_category": "Chartered Accountants & GST Firms", "synonyms": ["Tax Audit Consultants", "Company Registration"]},
            {"sub_category": "Corporate Law & IP Attorneys", "synonyms": ["Trademark Lawyers", "NCLT Legal Advisors"]},
        ],
    },
}

CURATED_GAP_TAXONOMIES: Dict[str, List[Dict[str, Any]]] = {
    "IN": [
        {"umbrella": "Software & Technology", "sub_umbrella": "SaaS & Cloud Products", "category": "B2B SaaS Product Companies", "synonyms": ["Enterprise Cloud SaaS", "B2B Tech Startups", "API Platforms"]},
        {"umbrella": "Software & Technology", "sub_umbrella": "AI & Data Engineering", "category": "AI & Machine Learning Startups", "synonyms": ["GenAI Agencies", "Data Science Consultants"]},
        {"umbrella": "Logistics & Cold Chain", "sub_umbrella": "Freight, Warehousing & 3PL", "category": "Packers & Movers", "synonyms": ["Packers and Movers", "Household Shifting Services", "Cargo Relocation"]},
        {"umbrella": "Construction & Real Estate", "sub_umbrella": "Architecture & Interiors", "category": "CCTV & Biometric Security", "synonyms": ["CCTV Camera Dealers", "Access Control Systems"]},
        {"umbrella": "Logistics & Cold Chain", "sub_umbrella": "Freight, Warehousing & 3PL", "category": "Cold Storage & Warehousing", "synonyms": ["Cold Chain Logistics", "Agri Cold Storage"]},
        {"umbrella": "Renewable Solar & EV", "sub_umbrella": "Solar EPC & Storage", "category": "Battery & Inverter Dealers", "synonyms": ["Solar Battery Shop", "UPS & Inverter Distributors"]},
        {"umbrella": "Manufacturing & Industrial", "sub_umbrella": "Machinery & CNC Fabrication", "category": "PET Preform & Packaging", "synonyms": ["Corrugated Box Manufacturers", "Stretch Film Wholesalers"]},
    ],
    "US": [
        {"umbrella": "Software & Technology", "sub_umbrella": "Cybersecurity & SOC", "category": "Cybersecurity & MSP IT", "synonyms": ["Managed IT Services", "Network Security Firms"]},
        {"umbrella": "Logistics & Cold Chain", "sub_umbrella": "Freight, Warehousing & 3PL", "category": "Self Storage & Moving", "synonyms": ["Climate Controlled Storage", "Local Moving Companies"]},
    ],
    "GB": [
        {"umbrella": "Software & Technology", "sub_umbrella": "Custom Software & App Development", "category": "UK FinTech & SaaS Agencies", "synonyms": ["Bespoke Software Houses", "Cloud DevOps UK"]},
        {"umbrella": "Manufacturing & Industrial", "sub_umbrella": "Machinery & CNC Fabrication", "category": "Skip Hire & Waste Management", "synonyms": ["Commercial Rubbish Clearance", "Licensed Waste Carriers"]},
    ],
    "AU": [
        {"umbrella": "Renewable Solar & EV", "sub_umbrella": "Solar EPC & Storage", "category": "Solar & Battery Storage (CEC)", "synonyms": ["Commercial Solar EPC", "Tesla Powerwall Installers"]},
    ],
    "AE": [
        {"umbrella": "Finance, Legal & CA", "sub_umbrella": "Chartered Accountants & Advisory", "category": "Freezone PRO & Golden Visa Desk", "synonyms": ["Amer Typing Centers", "Mainland Company Formation"]},
    ],
}


def sync_structured_taxonomy_tree(db: ClusterDB) -> Dict[str, Any]:
    """Seeds the full 3-tier Umbrella -> Sub-Umbrella -> Sub-Category tree idempotently into SQLite."""
    rows: List[Dict[str, Any]] = []
    for umbrella, subs in BASE_UMBRELLA_TREE.items():
        for sub_umbrella, items in subs.items():
            for item in items:
                rows.append(
                    {
                        "umbrella": umbrella,
                        "sub_umbrella": sub_umbrella,
                        "sub_category": item["sub_category"],
                        "synonyms": item.get("synonyms") or [item["sub_category"]],
                        "countries": ["IN", "US", "GB", "AU", "AE"],
                        "source": "canonical_tree",
                    }
                )
    inserted = db.upsert_taxonomy_tree_bulk(rows)
    tree = db.get_structured_taxonomy_tree()
    return {"ok": True, "rows_synced": inserted, **tree}


async def _research_online_sources(cc: str) -> List[Dict[str, Any]]:
    """
    Queries live open internet sources (Wikipedia OpenSearch + OSM Taginfo API)
    with crisp non-blocking timeouts to learn emerging B2B categories & industry concepts.
    """
    discoveries: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=4.0, headers={"User-Agent": "JarvisClusterBot/1.0"}) as client:
        # 1) Wikipedia OpenSearch for B2B Software & Industrial sectors
        for search_q, umbrella, sub_u in [
            ("Software industry in India", "Software & Technology", "SaaS & Cloud Products"),
            ("Industrial automation business", "Manufacturing & Industrial", "Electrical & Automation"),
        ]:
            try:
                wr = await client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={"action": "opensearch", "search": search_q, "limit": 3, "format": "json"},
                )
                if wr.status_code == 200:
                    payload = wr.json()
                    titles = payload[1] if isinstance(payload, list) and len(payload) > 1 else []
                    urls = payload[3] if isinstance(payload, list) and len(payload) > 3 else []
                    for i, title in enumerate(titles[:2]):
                        clean_title = str(title).strip()
                        if clean_title:
                            discoveries.append(
                                {
                                    "topic": f"Wikipedia Research: {clean_title}",
                                    "source_url": str(urls[i]) if i < len(urls) else "https://en.wikipedia.org",
                                    "summary": f"Analyzed '{clean_title}' from Wikipedia for {cc} market -> mapped under {umbrella} > {sub_u}.",
                                    "umbrella": umbrella,
                                    "sub_umbrella": sub_u,
                                    "category": clean_title,
                                    "synonyms": [clean_title, f"{clean_title} Services", f"{clean_title} Providers"],
                                }
                            )
            except Exception:
                pass

        # 2) OpenStreetMap Taginfo API for commercial POI tags (`office=*`, `craft=*`)
        try:
            tr = await client.get(
                "https://taginfo.openstreetmap.org/api/4/key/values",
                params={"key": "office", "page": 1, "rp": 8, "sortname": "count", "sortorder": "desc"},
            )
            if tr.status_code == 200:
                items = (tr.json() or {}).get("data") or []
                mapped_tags = []
                for it in items:
                    val = str(it.get("value") or "").replace("_", " ").strip().title()
                    if val and val.lower() not in {"yes", "company"}:
                        mapped_tags.append(val)
                if mapped_tags:
                    first_tag = f"OSM Commercial {mapped_tags[0]} Offices"
                    discoveries.append(
                        {
                            "topic": "OSM Taginfo Commercial POI Intelligence",
                            "source_url": "https://taginfo.openstreetmap.org/keys/office",
                            "summary": f"Learned top OSM global B2B office tags: {', '.join(mapped_tags[:5])} -> prioritized for {cc} Software & Professional hubs.",
                            "umbrella": "Software & Technology" if "It" in mapped_tags or "Software" in mapped_tags else "Finance, Legal & CA",
                            "sub_umbrella": "Custom Software & App Development" if "It" in mapped_tags else "Chartered Accountants & Advisory",
                            "category": first_tag,
                            "synonyms": [f"{t} Office" for t in mapped_tags[:4]],
                        }
                    )
        except Exception:
            pass
    return discoveries


async def discover_and_seed_new_taxonomies(
    db: ClusterDB,
    country: str = "IN",
    llm_model: str = "qwen2.5:1.5b",
    max_zones: int = 20,
    seed_into_jobs: bool = True,
) -> Dict[str, Any]:
    cc = str(country or "IN").upper()
    sync_structured_taxonomy_tree(db)

    existing_rows = db.list_discovered_taxonomies(limit=120)
    already = {r["category"].lower() for r in existing_rows if r["country"] == cc}

    candidates: List[Dict[str, Any]] = []
    for item in CURATED_GAP_TAXONOMIES.get(cc, []):
        if item["category"].lower() not in already:
            candidates.append({**item, "source": "curated_gap_pack"})

    # Real Internet Research (Wikipedia + OSM Taginfo)
    online_items = await _research_online_sources(cc)
    for oi in online_items:
        db.record_online_learning(
            topic=oi["topic"],
            summary=oi["summary"],
            source_url=oi["source_url"],
            items_added=len(oi.get("synonyms") or []),
        )
        if oi["category"].lower() not in already:
            candidates.append(
                {
                    "umbrella": oi["umbrella"],
                    "sub_umbrella": oi["sub_umbrella"],
                    "category": oi["category"],
                    "synonyms": oi["synonyms"],
                    "source": "internet_learned",
                }
            )

    # Also ask local Small Ollama LLM to suggest missing high-value B2B sub-categories if online
    if llm_model and llm_model != "none":
        try:
            prompt = json.dumps(
                {
                    "task": f"Suggest 3 profitable local B2B business categories (including Software/Tech or Industrial) in {cc} missing from basic lists, with search synonyms. Return JSON: {{\"categories\":[{{\"umbrella\":\"Software & Technology\",\"sub_umbrella\":\"SaaS & Cloud Products\",\"category\":\"Name\",\"synonyms\":[\"syn1\",\"syn2\"]}}]}}",
                    "already_discovered": list(already)[:15],
                }
            )
            async with httpx.AsyncClient(timeout=8.0) as client:
                r = await client.post(
                    f"{OLLAMA_URL}/api/chat",
                    json={
                        "model": llm_model,
                        "format": "json",
                        "stream": False,
                        "options": {"num_ctx": 1536, "temperature": 0.3, "num_predict": 180},
                        "messages": [{"role": "user", "content": prompt}],
                    },
                )
                if r.status_code == 200:
                    parsed = json.loads(r.json().get("message", {}).get("content", "{}"))
                    for cat in parsed.get("categories") or []:
                        nm = str(cat.get("category") or "").strip()
                        if nm and nm.lower() not in already:
                            syns = [str(s).strip() for s in (cat.get("synonyms") or []) if str(s).strip()]
                            u_nm = str(cat.get("umbrella") or "Software & Technology").strip()
                            su_nm = str(cat.get("sub_umbrella") or "AI & Emerging Tech").strip()
                            candidates.append(
                                {
                                    "umbrella": u_nm,
                                    "sub_umbrella": su_nm,
                                    "category": nm,
                                    "synonyms": syns or [nm],
                                    "source": "internet_learned",
                                }
                            )
                            db.record_online_learning(
                                topic=f"AI Gap Discovery ({llm_model}): {nm}",
                                summary=f"Synthesized missing {cc} sector '{nm}' under {u_nm} > {su_nm} with synonyms: {', '.join(syns[:3])}.",
                                source_url="local://ollama-reasoner",
                                items_added=len(syns) or 1,
                            )
        except Exception:
            pass

    discovered_now: List[str] = []
    tree_rows: List[Dict[str, Any]] = []
    jobs_queued = 0
    zones = load_atlas_zones(cc, max_zones=max_zones, scope_filter="all") if seed_into_jobs else []

    for c in candidates[:8]:
        cat = c["category"]
        syns = list(dict.fromkeys([*(c.get("synonyms") or []), *get_country_psychology_synonyms(cc, cat)]))
        db.save_discovered_taxonomy(cc, cat, syns, source=c.get("source", "internet_learned"), seeded=1 if zones else 0)
        tree_rows.append(
            {
                "umbrella": c.get("umbrella", "Emerging Sectors"),
                "sub_umbrella": c.get("sub_umbrella", "Discovered Online"),
                "sub_category": cat,
                "synonyms": syns,
                "countries": [cc],
                "source": "internet_learned" if c.get("source") != "curated_gap_pack" else "canonical_tree",
            }
        )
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

    if tree_rows:
        db.upsert_taxonomy_tree_bulk(tree_rows)

    return {
        "ok": True,
        "country": cc,
        "discovered_now": discovered_now,
        "jobs_queued": jobs_queued,
        "all_discovered": db.list_discovered_taxonomies(limit=25),
        "online_learnings": db.get_online_learnings(limit=12),
        "taxonomy_tree": db.get_structured_taxonomy_tree(),
    }
