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

# Pass B: Exhaustive Google Business Profile (GBP) Master Umbrella Pack across all commercial trades
GOOGLE_CATEGORY_MASTER_PACK: Dict[str, Dict[str, List[Dict[str, Any]]]] = {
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


def get_universal_sweep_queries(include_wildcard: bool = True, max_categories: int = 24) -> List[Dict[str, Any]]:
    """Returns Wildcard + Broad Master GBP sweep queries so zones extract EVERY business."""
    out: List[Dict[str, Any]] = []
    if include_wildcard:
        for w in WILDCARD_AREA_SWEEPS:
            out.append({"category": w["sub_category"], "subcategories": w["synonyms"], "priority": 1})
    for umb, subs in GOOGLE_CATEGORY_MASTER_PACK.items():
        for _, items in subs.items():
            for it in items:
                out.append({"category": it["sub_category"], "subcategories": it["synonyms"], "priority": 4})
                if len(out) >= max_categories:
                    return out
    return out
