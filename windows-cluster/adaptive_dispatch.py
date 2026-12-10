"""
windows-cluster/adaptive_dispatch.py
Phase 5 Adaptive Nationwide Density Dispatch & Auto-Quadrant Saturation Splitter.
Classifies hubs into Tier-A Metro, Tier-B District Town, and Tier-C Rural Mandal
so rural sweeps don't waste 70% of requests on non-existent urban niches while
dense metros auto-split into NE/NW/SE/SW micro-quadrants (max depth 2).
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

METRO_HUB_NAMES = {
    "hyderabad", "visakhapatnam", "vijayawada", "guntur", "tirupati", "kurnool",
    "rajahmundry", "kakinada", "nellore", "warangal", "karimnagar", "nizamabad",
    "bengaluru", "bangalore", "chennai", "coimbatore", "madurai", "kochi",
    "mumbai", "pune", "nagpur", "ahmedabad", "surat", "vadodara", "jaipur",
    "delhi", "new delhi", "gurugram", "noida", "kolkata", "lucknow", "kanpur",
    "patna", "bhopal", "indore", "bhubaneswar", "chandigarh", "guwahati",
}

TOWN_HUB_NAMES = {
    "tenali", "chilakaluripet", "narasaraopet", "bapatla", "sattenapalle",
    "mangalagiri", "tuni", "ongole", "eluru", "machilipatnam", "bhimavaram",
    "tadepalligudem", "tanuku", "ananthapur", "anantapur", "kadapa", "proddatur",
    "chittoor", "madanapalle", "srikakulam", "vizianagaram", "nandyal", "adoni",
    "kodad", "suryapet", "nalgonda", "khammam", "mahbubnagar", "miryalaguda",
    "siddipet", "mancherial", "ramagundam", "adilabad", "nirmal",
}

NICHE_URBAN_SKIP_TERMS = (
    "rpa", "robotic process", "venture capital", "angel investor", "private equity",
    "hedge fund", "saas", "blockchain", "web3", "semiconductor", "forex",
    "mergers", "patent attorney", "data center", "biotech", "aerospace",
    "enterprise erp", "quantitative", "investment bank", "ai agent",
    "kubernetes", "devops", "cybersecurity consulting", "cosmetic surgery",
)

CORE_TOWN_TERMS = (
    "wedding", "bridal", "saree", "catering", "banquet", "mandapam", "tent",
    "florist", "dj", "sound", "photograph", "videograph", "event", "resort",
    "hotel", "salon", "makeup", "card", "car rental", "hospital", "clinic",
    "doctor", "medical", "dental", "pharma", "diagnostic", "pathology", "lab",
    "eye", "school", "college", "tuition", "coaching", "restaurant", "bakery",
    "sweet", "jewel", "hardware", "cement", "steel", "paint", "tile", "marble",
    "electrical", "plumbing", "furniture", "mobile", "computer", "auto", "garage",
    "tractor", "agri", "fertilizer", "seed", "rice mill", "cold storage",
    "transport", "logistics", "real estate", "builder", "architect", "lawyer",
    "chartered accountant", "gst", "bank", "insurance", "gym", "supermarket",
    "kirana", "grocery", "wildcard", "all business",
)


def classify_hub_density(
    zone_name: str,
    district: str = "",
    population: int = 0,
    historical_leads: int = 0,
) -> str:
    """Returns HUB_METRO (Tier-A), HUB_TOWN (Tier-B), or HUB_RURAL (Tier-C)."""
    zn = str(zone_name or "").strip().lower()
    dn = str(district or "").strip().lower()
    pop = int(population or 0)
    hist = int(historical_leads or 0)

    if zn in METRO_HUB_NAMES or pop >= 250_000 or hist >= 400:
        return "HUB_METRO"
    if zn in TOWN_HUB_NAMES or (zn and zn == dn) or pop >= 30_000 or hist >= 80:
        return "HUB_TOWN"
    return "HUB_RURAL"


def should_dispatch_category(
    hub_tier: str,
    category: str,
    priority: int = 4,
    wildcard_hits: int = 0,
) -> bool:
    """
    Adaptive Density Filter:
      - HUB_METRO: dispatches all 249+ categories + micro-quadrants.
      - HUB_TOWN: runs Tier 1–2 + Core commercial (~120); expands Tier 3–4 niche ONLY if wildcard_hits >= 15.
      - HUB_RURAL: runs Tier 1–2 + Core local/wildcards; skips guaranteed-zero urban niches unless wildcard_hits >= 8.
    """
    tier = str(hub_tier or "HUB_TOWN").upper()
    cat_low = str(category or "").strip().lower()
    prio = int(priority or 4)
    hits = int(wildcard_hits or 0)

    if tier == "HUB_METRO":
        return True

    is_niche_urban = any(tok in cat_low for tok in NICHE_URBAN_SKIP_TERMS)
    if tier == "HUB_RURAL":
        if prio <= 2 or "wildcard" in cat_low or "all business" in cat_low:
            return True
        if is_niche_urban and hits < 8:
            return False
        if any(tok in cat_low for tok in CORE_TOWN_TERMS):
            return True
        return hits >= 8

    # HUB_TOWN (Tier-B District/Town)
    if prio <= 2 or "wildcard" in cat_low or "all business" in cat_low:
        return True
    if is_niche_urban and hits < 15:
        return False
    if any(tok in cat_low for tok in CORE_TOWN_TERMS):
        return True
    return hits >= 15


def build_quadrant_boxes(
    lat: float,
    lng: float,
    radius_km: float,
    quadrant_depth: int = 0,
    max_depth: int = 2,
) -> List[Dict[str, Any]]:
    """
    Splits a saturated zone bounding box into 4 child tiles (NE, NW, SE, SW).
    Stops cleanly when quadrant_depth >= max_depth (default 2).
    """
    depth = int(quadrant_depth or 0)
    if depth >= int(max_depth):
        return []
    try:
        clat = float(lat or 0.0)
        clng = float(lng or 0.0)
        rad = max(2.0, float(radius_km or 5.0))
    except Exception:
        return []
    if clat == 0.0 and clng == 0.0:
        return []

    child_radius = round(max(1.5, rad * 0.52), 2)
    dlat = (rad * 0.45) / 111.0
    cos_lat = max(0.25, math.cos(math.radians(clat)))
    dlng = (rad * 0.45) / (111.32 * cos_lat)

    offsets = (
        ("NE", +dlat, +dlng),
        ("NW", +dlat, -dlng),
        ("SE", -dlat, +dlng),
        ("SW", -dlat, -dlng),
    )
    children: List[Dict[str, Any]] = []
    for tag, oy, ox in offsets:
        children.append(
            {
                "quadrant_tag": tag,
                "lat": round(clat + oy, 6),
                "lng": round(clng + ox, 6),
                "radius_km": child_radius,
                "quadrant_depth": depth + 1,
            }
        )
    return children


def is_zone_saturated(
    raw_count: int,
    engine_cap: int = 60,
    quadrant_depth: int = 0,
    max_depth: int = 2,
) -> bool:
    if int(quadrant_depth or 0) >= int(max_depth):
        return False
    threshold = max(45, int(round(max(20, int(engine_cap or 60)) * 0.85)))
    return int(raw_count or 0) >= min(60, threshold)
