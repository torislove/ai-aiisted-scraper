"""
windows-cluster/google_categories.py
Universal All-Business Wildcard Sweeps + Full Google Business Category (GBP) Master Sync.
Combines:
  1) Pass A: Wildcard Commercial Area Discovery (catches EVERY public shop, office, clinic,
     factory, wholesaler & service in a zone even outside fixed lists)
  2) Pass B: Comprehensive 20-Umbrella Google Business Categories + repo NAICS/Commodity/Niche packs
     synced directly into SQLite `taxonomy_tree`.
"""

from __future__ import annotations

from typing import Any, Dict, List

from db import ClusterDB


# Pass A: Broad area sweeps across 4-quadrant micro-grids & OSM raw POIs so NO business is missed
WILDCARD_AREA_SWEEPS: List[Dict[str, Any]] = [
    {
        "umbrella": "All-Business Wildcard Sweeps",
        "sub_umbrella": "Universal Area Discovery (Every Business)",
        "sub_category": "All Commercial Businesses & Shops",
        "synonyms": ["businesses", "commercial stores", "local shops", "enterprise offices", "showrooms"],
    },
    {
        "umbrella": "All-Business Wildcard Sweeps",
        "sub_umbrella": "Universal Area Discovery (Every Business)",
        "sub_category": "All Wholesalers, Distributors & Agencies",
        "synonyms": ["wholesale dealers", "distributors", "stockists", "trading company", "B2B suppliers"],
    },
    {
        "umbrella": "All-Business Wildcard Sweeps",
        "sub_umbrella": "Universal Area Discovery (Every Business)",
        "sub_category": "All Factories, Mills & Workshops",
        "synonyms": ["manufacturing unit", "industrial factory", "workshop", "fabricators", "export house"],
    },
    {
        "umbrella": "All-Business Wildcard Sweeps",
        "sub_umbrella": "Universal Area Discovery (Every Business)",
        "sub_category": "All Service Centers & Professional Offices",
        "synonyms": ["consultants", "service center", "authorized dealer", "contractors", "repair agency"],
    },
]

# Tier-1 Event Master Pack + Pass B Comprehensive Google Business Categories
GOOGLE_CATEGORY_MASTER_PACK: Dict[str, Dict[str, List[Dict[str, Any]]]] = {
    "Events, Weddings & Occasions": {
        "Event Planners, Venues & Catering": [
            {"sub_category": "Events, Weddings & Event Planners", "synonyms": ["Wedding Planners", "Corporate Event Organizers", "Party Planners"]},
            {"sub_category": "Banquet Halls, Mandapams & Venues", "synonyms": ["Function Halls", "Kalyana Mandapam", "Convention Centers", "Marriage Lawns"]},
            {"sub_category": "Catering Services & Food Caterers", "synonyms": ["Wedding Caterers", "Veg & Non-Veg Catering", "Outdoor Event Catering"]},
            {"sub_category": "Tent House, Stage & Event Decoration", "synonyms": ["Shamiyana Pandal", "Flower Stage Decor", "Event Furniture Hire"]},
            {"sub_category": "Event Planners, Sound & Photography", "synonyms": ["Wedding Photographers", "DJ Lights Rental", "Tent House"]},
        ],
        "Photography, Decor, Sound & Bridal": [
            {"sub_category": "Photographers, Studios & Videography", "synonyms": ["Candid Wedding Photography", "Drone Filming", "Pre-Wedding Studio"]},
            {"sub_category": "Florists, Garland & Stage Flower Decorators", "synonyms": ["Fresh Flower Market", "Wedding Stage Florists", "Bouquet Delivery"]},
            {"sub_category": "DJ, Sound Systems & LED Video Walls", "synonyms": ["Concert Sound Rental", "Event Lighting Trusses", "Silent DG Generator"]},
            {"sub_category": "Bridal Makeup Artists & Wedding Salons", "synonyms": ["Bridal Makeup Studio", "Mehndi Artist", "Groom Stylist"]},
            {"sub_category": "Wedding Cards, Return Gifts & Car Rental", "synonyms": ["Wedding Invitation Printers", "Wedding Luxury Cars", "Live Barat Band"]},
        ],
    },
    "Retail, Jewellery & Shopping": {
        "Jewellery, Bullion & Luxury": [
            {"sub_category": "Gold & Diamond Jewellery Showrooms", "synonyms": ["Jewellery Store", "Bullion Dealers", "Goldsmith"]},
            {"sub_category": "Imitation & Fashion Jewellery", "synonyms": ["Artificial Jewellery Wholesalers", "1 Gram Gold Shop"]},
            {"sub_category": "Watch & Optical Showrooms", "synonyms": ["Opticians", "Eyewear Store", "Watch Dealers"]},
        ],
        "Textiles, Garments & Footwear": [
            {"sub_category": "Saree, Bridal & Ethnic Wear", "synonyms": ["Silk Saree Shop", "Boutique", "Handloom Emporium"]},
            {"sub_category": "Readymade Garments & Apparel Wholesale", "synonyms": ["Clothing Wholesale", "Menswear Store", "Textile Merchants"]},
            {"sub_category": "Footwear & Leather Goods", "synonyms": ["Shoe Store", "Wholesale Chappal Market", "Leather Bags"]},
        ],
        "Grocery, Kirana & Consumer Stores": [
            {"sub_category": "Supermarkets & Departmental Stores", "synonyms": ["Hypermarket", "Kirana Wholesale", "Provision Store"]},
            {"sub_category": "Hardware, Paints & Sanitaryware", "synonyms": ["Plywood & Glass", "Tiles Showroom", "Asian Paints Dealer"]},
            {"sub_category": "Furniture & Home Furnishings", "synonyms": ["Mattress Store", "Office Furniture", "Wooden Handicrafts"]},
        ],
    },
    "Automotive, Transport & EV": {
        "Dealers, Garages & Spares": [
            {"sub_category": "Car & Bike Dealerships", "synonyms": ["Automobile Showroom", "Used Car Dealers", "Two Wheeler Agency"]},
            {"sub_category": "Auto Spare Parts & Tyre Wholesalers", "synonyms": ["Tyre Dealers", "Battery & Lubricant Shop", "Car Accessories"]},
            {"sub_category": "Car Detailing, Denting & Workshops", "synonyms": ["Car Service Center", "Wheel Alignment", "Multi Brand Garage"]},
        ],
    },
    "Food, Restaurants & Hospitality": {
        "Dining, Bakeries & Catering": [
            {"sub_category": "Restaurants, Cafes & Cloud Kitchens", "synonyms": ["Fine Dining", "Fast Food", "Biryani House", "Bakery & Cake Shop"]},
            {"sub_category": "Hotels, Resorts & Banquet Halls", "synonyms": ["Marriage Function Hall", "Lodge & Inn", "Convention Center"]},
            {"sub_category": "Sweets, Namkeen & Beverage Distributors", "synonyms": ["Mithai Shop", "Ice Cream Parlour", "FMCG Beverage Agency"]},
        ],
    },
    "Electronics, Telecom & Printing": {
        "Mobiles, Computers & Appliances": [
            {"sub_category": "Laptop, Computer & CCTV Showrooms", "synonyms": ["IT Hardware Dealers", "Computer Repair", "Printer Sales"]},
            {"sub_category": "Mobile Phone Stores & Accessories", "synonyms": ["Smartphone Showroom", "Mobile Wholesale", "Telecom Franchise"]},
            {"sub_category": "Home Appliances & AC Showrooms", "synonyms": ["Electronics Megastore", "AC Service Center", "RO Water Purifier"]},
        ],
        "Printing, Signage & Events": [
            {"sub_category": "Offset Printing, Flex & LED Signboards", "synonyms": ["Digital Printing Press", "3D Acrylic Letters", "Packaging Boxes"]},
            {"sub_category": "Event Planners, Sound & Photography", "synonyms": ["Wedding Photographers", "DJ Lights Rental", "Tent House"]},
        ],
    },
    "Agriculture, Agro-Tech & Food Processing": {
        "Seeds, Fertilizers & Mills": [
            {"sub_category": "Seeds, Pesticides & Fertilizer Dealers", "synonyms": ["Agro Center", "Kisan Seva Kendra", "Drip Irrigation"]},
            {"sub_category": "Rice, Dal, Oil & Spice Mills", "synonyms": ["Cold Pressed Oil Mill", "Agro Commodity Traders", "Cold Storage"]},
            {"sub_category": "Dairy Farms, Poultry & Veterinary", "synonyms": ["Poultry Hatchery", "Milk Chilling Center", "Pet & Vet Clinic"]},
        ],
    },
    "Education, Coaching & Wellness": {
        "Schools, Colleges & Training": [
            {"sub_category": "Schools, Colleges & Universities", "synonyms": ["CBSE School", "Engineering College", "Polytechnic"]},
            {"sub_category": "Coaching Institutes, Overseas & IT Training", "synonyms": ["NEET JEE Coaching", "IELTS Consultancy", "Coding Bootcamp"]},
        ],
        "Salons, Gyms & Personal Care": [
            {"sub_category": "Unisex Salons, Spas & Beauty Parlours", "synonyms": ["Bridal Makeup Studio", "Skin Aesthetics", "Barber Salon"]},
            {"sub_category": "Gyms, Yoga & CrossFit Studios", "synonyms": ["Fitness Center", "Martial Arts Academy", "Sports Club"]},
        ],
    },
    "All Professionals & Licensed Specialists": {
        "Medical & Healthcare Practitioners": [
            {"sub_category": "Doctors & Multi-Speciality Physicians", "synonyms": ["General Physician", "MBBS MD Doctor", "Family Clinic"]},
            {"sub_category": "Surgeons, Orthopedics & Dermatologists", "synonyms": ["Orthopedic Surgeon", "Skin Specialist", "Pediatrician"]},
            {"sub_category": "Dentists, Eye Specialists & Physiotherapists", "synonyms": ["Dental Clinic", "Ophthalmologist", "Physiotherapy Center"]},
        ],
        "Legal, Finance & Corporate Advisors": [
            {"sub_category": "Chartered Accountants & Tax Consultants", "synonyms": ["CA Firm", "GST Auditor", "Company Secretary"]},
            {"sub_category": "Advocates, Corporate & Property Lawyers", "synonyms": ["High Court Advocate", "RERA Lawyer", "Trademark Attorney"]},
            {"sub_category": "Insurance, Wealth & Loan Advisors", "synonyms": ["Certified Financial Planner", "Mutual Fund Advisor", "Corporate Insurance"]},
        ],
        "Engineering, Architecture & Real Estate": [
            {"sub_category": "Licensed Architects & Interior Designers", "synonyms": ["Architecture Studio", "Structural Engineer", "Turnkey Interiors"]},
            {"sub_category": "Civil Engineers, Builders & Land Surveyors", "synonyms": ["MEP Consultants", "Construction Project Engineers", "Property Brokers"]},
        ],
        "Skilled Technicians & Field Professionals": [
            {"sub_category": "Licensed Electricians & Plumbing Contractors", "synonyms": ["Industrial Electrician", "Commercial Plumber", "Motor Winding"]},
            {"sub_category": "HVAC, AC Engineers & Solar Installers", "synonyms": ["Chiller Maintenance", "Rooftop Solar Engineer", "CCTV Technician"]},
        ],
    },
}


def sync_all_google_categories_to_tree(db: ClusterDB) -> Dict[str, Any]:
    """
    Combines Wildcard All-Business sweeps + Full Google Category Master Pack +
    Repo Taxonomies (NAICS/Commodities/Niches/ExtraStores) into `taxonomy_tree`.
    """
    from taxonomy_explorer import sync_structured_taxonomy_tree
    sync_structured_taxonomy_tree(db)

    rows: List[Dict[str, Any]] = []
    for w in WILDCARD_AREA_SWEEPS:
        rows.append({**w, "countries": ["IN", "US", "GB", "AU", "AE"], "source": "wildcard_all_business"})

    for umbrella, subs in GOOGLE_CATEGORY_MASTER_PACK.items():
        for sub_umbrella, items in subs.items():
            for it in items:
                rows.append(
                    {
                        "umbrella": umbrella,
                        "sub_umbrella": sub_umbrella,
                        "sub_category": it["sub_category"],
                        "synonyms": it["synonyms"],
                        "countries": ["IN", "US", "GB", "AU", "AE"],
                        "source": "google_gbp_master",
                    }
                )

    # Pull dynamic repo categories (Commodities, NAICS, Extra Stores, Niches) into Google Master Umbrella buckets
    try:
        from knowledge_trainer import extract_all_repo_taxonomies
        repo_tax = extract_all_repo_taxonomies()
        src_map = {
            "umbrella": ("Core B2B Umbrellas", "Commercial Sectors"),
            "naics": ("NAICS Global Sectors", "Industrial & Service Trades"),
            "commodity": ("Wholesale Commodities & Traders", "Raw Materials & Supply"),
            "niche": ("High-Value Niche Trades", "Specialized B2B"),
            "medical_specialist": ("Healthcare & Pharma", "Medical Specialists"),
            "trending": ("High-Growth Trending Trades", "Emerging Local Markets"),
            "retail_store": ("Retail, Jewellery & Shopping", "Specialty Retail Stores"),
        }
        for c in (repo_tax.get("categories") or [])[:220]:
            umb, sub_u = src_map.get(c.get("source"), ("Extended Google Categories", "Local Commercial"))
            rows.append(
                {
                    "umbrella": umb,
                    "sub_umbrella": sub_u,
                    "sub_category": c["category"],
                    "synonyms": (c.get("subcategories") or [c["category"]])[:10],
                    "countries": c.get("countries") or ["ALL"],
                    "source": "google_gbp_master",
                }
            )
    except Exception:
        pass

    inserted = db.upsert_taxonomy_tree_bulk(rows)
    tree = db.get_structured_taxonomy_tree()
    return {"ok": True, "synced_count": inserted, **tree}


def is_foreign_specialist_noise(category: str, country: str = "IN") -> bool:
    """
    Prevents German/French medical category strings in the repo seed pack from polluting
    IN/US/GB/AU/AE scraping waves or counting against English/Indian completeness.
    """
    cc = str(country or "IN").upper()
    if cc in ("DE", "AT", "CH", "FR"):
        return False
    low = str(category or "").lower()
    if any(ch in low for ch in ("ä", "ö", "ü", "ß", "é", "è", "ê", "à")):
        return True
    foreign_tokens = (
        "allgemeinmedizin", "hausärzte", "orthopäden", "kardiologen", "hautärzte",
        "frauenärzte", "kinderärzte", "neurologen", "augenärzte", "hno-ärzte",
        "gastroenterologie", "urologen", "onkologie", "diabetologie", "lungenärzte",
        "nephrologie", "psychiatrie", "médecins", "chirurgiens", "cardiologues",
        "dermatologues", "généralistes", "herzpraxen", "unfallchirurgie", "innere medizin",
    )
    return any(tok in low for tok in foreign_tokens)


def classify_category_tier(category: str, umbrella: str = "") -> int:
    """
    Strict Global 4-Tier Execution Priority across ALL connected PCs:
      Tier 1: ALL Event-related categories FIRST
      Tier 2: ALL Hospitals, Clinics, Diagnostics & Medical Healthcare SECOND
      Tier 3: High-Value Commercial, Real Estate, Professionals, IT & Hotels THIRD
      Tier 4: All-Business Wildcards & Remaining Long-Tail Sectors FOURTH
    """
    text = f"{category} {umbrella}".lower()
    tier1_events = (
        "event", "wedding", "banquet", "mandapam", "function hall", "convention",
        "cater", "tent house", "shamiyana", "pandal", "stage decor", "florist",
        "flower", "garland", "photographer", "videograph", "bridal", "mehndi",
        "dj", "sound system", "led wall", "invitation", "return gift", "barat",
    )
    if any(k in text for k in tier1_events):
        return 1

    tier2_hospitals = (
        "hospital", "clinic", "medical", "doctor", "physician", "surgeon",
        "dental", "dentist", "ortho", "cardio", "gynec", "maternity", "pediatric",
        "diagnostic", "pathology", "pharmacy", "chemist", "pharma", "nursing home",
        "eye care", "ophthalmolog", "ent ", "dermatolog", "neurolog", "urolog",
        "oncolog", "diabet", "physiotherap", "ayurveda", "healthcare",
    )
    if any(k in text for k in tier2_hospitals):
        return 2

    tier3_high_value = (
        "jewel", "gold", "diamond", "architect", "interior", "builder", "real estate",
        "hotel", "resort", "restaurant", "bakery", "chartered accountant", "tax",
        "lawyer", "advocate", "insurance", "financial", "software", "it ", "saas",
        "ai ", "cybersecurity", "cloud", "digital marketing", "coaching", "college",
        "university", "school", "dealership", "auto spare", "cctv",
    )
    if any(k in text for k in tier3_high_value):
        return 3

    return 4


def get_universal_sweep_queries(include_wildcard: bool = True, max_categories: int = 24) -> List[Dict[str, Any]]:
    """Returns Tier-ordered master GBP sweep queries (Events Tier 1 -> Hospitals Tier 2 -> High-Value -> Wildcards)."""
    out: List[Dict[str, Any]] = []
    for umb, subs in GOOGLE_CATEGORY_MASTER_PACK.items():
        for _, items in subs.items():
            for it in items:
                tier = classify_category_tier(it["sub_category"], umb)
                out.append({"category": it["sub_category"], "subcategories": it["synonyms"], "priority": tier, "tier": tier})
    if include_wildcard:
        for w in WILDCARD_AREA_SWEEPS:
            out.append({"category": w["sub_category"], "subcategories": w["synonyms"], "priority": 4, "tier": 4})
    out.sort(key=lambda x: (int(x.get("tier") or 4), x["category"]))
    if max_categories > 0:
        return out[:max_categories]
    return out
