"""
windows-cluster/estimator.py
State, District, and Zone Expected Business Universe Estimator + Completeness Tracker
+ Country Buyer Psychology Synonym Matrix (IN, US, GB, AU, AE + secondary markets).
"""

from __future__ import annotations

from typing import Any, Dict, List

from db import ClusterDB


COUNTRY_DENSITY_MULTIPLIER = {
    "IN": 1.35,  # High commercial street density per municipal zone
    "US": 1.15,
    "GB": 1.05,
    "AU": 0.90,
    "AE": 1.25,
    "CA": 0.95,
    "DE": 1.05,
    "FR": 1.00,
    "SG": 1.40,
    "IE": 0.85,
    "NZ": 0.80,
}

CATEGORY_BASE_PER_ZONE = {
    "hospitals": 18,
    "clinics": 42,
    "dental": 24,
    "schools": 22,
    "colleges": 10,
    "contractors": 38,
    "lawyers": 28,
    "restaurants": 65,
    "hotels": 26,
    "automotive": 36,
    "salons": 45,
    "real_estate": 34,
    "financial": 30,
    "manufacturing": 28,
    "wholesale": 35,
    "pharmacies": 40,
    "diagnostics": 18,
    "veterinary": 12,
}

# Encodes how local customers & directories name categories in each market
BUYER_PSYCHOLOGY_SYNONYMS: Dict[str, Dict[str, List[str]]] = {
    "IN": {
        "hospitals": ["Multi-Speciality Hospitals", "Nursing Homes & Maternity", "Polyclinics & Care Centres"],
        "clinics": ["Family Doctors & Physicians", "Medical Clinics & Polyclinics", "Specialist Doctors"],
        "contractors": ["Sanitaryware & Hardware Stores", "Civil & Building Contractors", "Plumbing & Borewell Contractors"],
        "pharmacies": ["Medical Hall & Chemists", "24/7 Pharmacy Stores", "Ayurvedic & Surgical Medicals"],
        "restaurants": ["Family Restaurants & Tiffins", "Biryani & Fast Food Centers", "Cafes & Sweet Houses"],
        "manufacturing": ["MSME Industrial Units", "Fabrication & Engineering Works", "Plastic & Packaging Units"],
        "retail": ["Kirana & Provision Stores", "Supermarkets & Mini Marts", "Electrical & Stationery Shops"],
    },
    "US": {
        "hospitals": ["Regional Medical Centers", "Urgent Care Clinics", "Ambulatory Surgery Centers"],
        "contractors": ["Emergency Plumbing & Rooter", "HVAC Heating & Cooling", "Licensed General Contractors"],
        "salons": ["Med Spa & Aesthetics", "Hair Salons & Barbershops", "Beauty Studios"],
        "lawyers": ["Personal Injury Attorneys", "Law Offices LLP", "Family & Corporate Lawyers"],
    },
    "GB": {
        "contractors": ["Gas Safe Heating Engineers", "NICEIC Electricians", "Builders Merchants"],
        "clinics": ["Private GP Surgery", "NHS Health Centres", "Physiotherapy Clinics"],
        "automotive": ["MOT & Service Garages", "Independent Mechanics", "Bodyshop Repairs"],
    },
    "AU": {
        "contractors": ["Licensed Plumbers & Gasfitters", "Sparky Master Electricians", "CEC Solar Installers"],
        "clinics": ["Bulk-Billing GP Clinics", "Medical & Allied Health Centres"],
        "automotive": ["Smash Repairs", "Mechanical Workshops", "Tyre & Auto Centres"],
    },
    "AE": {
        "contractors": ["MEP Contracting Companies", "Interior Fit-Out Contractors", "AC Maintenance Services"],
        "financial": ["PRO & Business Setup Services", "Freezone Typing & Corporate Consultants"],
        "retail": ["Baqala & Mini Marts", "Luxury Oud & Perfumery", "Hypermarkets"],
    },
}


def get_country_psychology_synonyms(country: str, category: str) -> List[str]:
    cc = str(country or "IN").upper()
    low = str(category or "").lower()
    table = BUYER_PSYCHOLOGY_SYNONYMS.get(cc) or BUYER_PSYCHOLOGY_SYNONYMS["IN"]
    for key, terms in table.items():
        if key in low or any(tok in low for tok in key.split("_")):
            return terms
    return [category]


def estimate_district_completeness(db: ClusterDB, country: str = "") -> List[Dict[str, Any]]:
    rows = db.get_district_progress(country=country)
    enriched: List[Dict[str, Any]] = []
    for r in rows:
        cc = str(r.get("country") or "IN").upper()
        c_mult = COUNTRY_DENSITY_MULTIPLIER.get(cc, 1.0)
        total_jobs = max(1, int(r.get("total_jobs") or 1))
        # Estimate ~32 expected unique commercial entities per zone×category packet weighted by country density
        estimated_leads = max(total_jobs * 20, int(round(total_jobs * 32 * c_mult)))
        actual_leads = int(r.get("actual_leads") or 0)
        completeness_pct = min(100.0, round((actual_leads / estimated_leads) * 100.0, 1)) if estimated_leads > 0 else 0.0
        enriched.append(
            {
                **r,
                "estimated_leads": estimated_leads,
                "completeness_pct": completeness_pct,
            }
        )
    return enriched
