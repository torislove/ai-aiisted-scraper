"""
windows-cluster/lead_cleaner.py
Commercial Lead Auto-Cleaner, OOB Auto-Zone Router & Business Genuineness Auditor:
- Repairs phone prefixes (IN, US, GB, AU, AE), builds WhatsApp links, strips directory junk
- Canonicalizes messy zone fragments ("3 Lalapet" -> "Lalapet")
- NEVER discards genuine out-of-bounds commercial leads: automatically routes them to their
  true State -> District -> Zone -> Pincode (e.g. "Kodad, Telangana 508206" -> state=Telangana, zone=Kodad)
- Computes unified 0-100 Genuineness & Richness score and quarantines only true fake/empty stubs
"""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional


JUNK_SITE_RE = re.compile(
    r"(justdial\.com|indiamart\.com|sulekha\.com|yellowpages\.|yelp\.com|wa\.me/|whatsapp\.com|facebook\.com/sharer|bit\.ly)",
    re.I,
)
JUNK_NAME_RE = re.compile(
    r"(&rlm;|&lrm;|&amp;|^(?:top\s+\d+|best\s+\d+|wholesale\s+markets\s+in|list\s+of)\b|\.\.\.$)",
    re.I,
)
DIAL_CODE = {"IN": "+91", "US": "+1", "GB": "+44", "AU": "+61", "AE": "+971"}

INDIA_PIN_PREFIX_STATE: Dict[str, str] = {
    "11": "Delhi",
    "12": "Haryana", "13": "Haryana",
    "14": "Punjab", "15": "Punjab", "16": "Punjab",
    "20": "Uttar Pradesh", "21": "Uttar Pradesh", "22": "Uttar Pradesh", "23": "Uttar Pradesh",
    "24": "Uttar Pradesh", "25": "Uttar Pradesh", "26": "Uttar Pradesh", "27": "Uttar Pradesh", "28": "Uttar Pradesh",
    "30": "Rajasthan", "31": "Rajasthan", "32": "Rajasthan", "33": "Rajasthan", "34": "Rajasthan",
    "36": "Gujarat", "37": "Gujarat", "38": "Gujarat", "39": "Gujarat",
    "40": "Maharashtra", "41": "Maharashtra", "42": "Maharashtra", "43": "Maharashtra", "44": "Maharashtra",
    "45": "Madhya Pradesh", "46": "Madhya Pradesh", "47": "Madhya Pradesh", "48": "Madhya Pradesh",
    "49": "Chhattisgarh",
    "50": "Telangana",
    "51": "Andhra Pradesh", "52": "Andhra Pradesh", "53": "Andhra Pradesh",
    "56": "Karnataka", "57": "Karnataka", "58": "Karnataka", "59": "Karnataka",
    "60": "Tamil Nadu", "61": "Tamil Nadu", "62": "Tamil Nadu", "63": "Tamil Nadu", "64": "Tamil Nadu",
    "67": "Kerala", "68": "Kerala", "69": "Kerala",
    "70": "West Bengal", "71": "West Bengal", "72": "West Bengal", "73": "West Bengal", "74": "West Bengal",
    "75": "Odisha", "76": "Odisha", "77": "Odisha",
    "78": "Assam", "80": "Bihar", "81": "Bihar", "82": "Jharkhand", "83": "Jharkhand",
}

STATE_GEO_BOUNDS: Dict[str, Dict[str, Any]] = {
    "andhra pradesh": {"lat": (12.5, 19.3), "lng": (76.6, 84.9), "pins": ("51", "52", "53"), "other_states": ("telangana", "tamil nadu", "karnataka", "odisha")},
    "telangana": {"lat": (15.8, 19.95), "lng": (77.1, 81.8), "pins": ("50",), "other_states": ("andhra pradesh", "maharashtra", "karnataka")},
    "karnataka": {"lat": (11.5, 18.5), "lng": (74.0, 78.7), "pins": ("56", "57", "58", "59"), "other_states": ("telangana", "andhra pradesh", "tamil nadu", "kerala", "maharashtra", "goa")},
    "tamil nadu": {"lat": (8.0, 13.6), "lng": (76.2, 80.4), "pins": ("60", "61", "62", "63", "64"), "other_states": ("kerala", "karnataka", "andhra pradesh", "puducherry")},
    "maharashtra": {"lat": (15.6, 22.1), "lng": (72.6, 80.9), "pins": ("40", "41", "42", "43", "44"), "other_states": ("gujarat", "telangana", "karnataka", "goa", "madhya pradesh")},
    "delhi": {"lat": (28.35, 28.92), "lng": (76.8, 77.4), "pins": ("11",), "other_states": ("haryana", "uttar pradesh")},
}


def normalize_business_key(name: str) -> str:
    """Normalizes business names cleanly for cross-zone 3-key deduplication."""
    s = str(name or "").lower()
    s = re.sub(r"\b(pvt|private|ltd|limited|llp|inc|corp|co|enterprises|traders)\b", "", s)
    return re.sub(r"[^a-z0-9]+", "", s)[:80]


FAKE_PHONE_SEQS = {
    "9876543210", "0123456789", "1234567890", "123456789", "919876543210",
    "9999999999", "8888888888", "7777777777", "6666666666", "5555555555", "0000000000",
}


def repair_phone(phone: str, country: str = "IN") -> tuple[str, str]:
    raw = str(phone or "").strip()
    if not raw:
        return "", ""
    digits = re.sub(r"\D+", "", raw)
    if len(digits) < 7 or len(set(digits)) <= 2 or digits in FAKE_PHONE_SEQS or digits[-10:] in FAKE_PHONE_SEQS:
        return "", ""

    cc = str(country or "IN").upper()
    if cc == "IN":
        if digits.startswith("91") and len(digits) == 12:
            d10 = digits[2:]
            return f"+91 {d10[:5]} {d10[5:]}", d10
        if digits.startswith("0") and len(digits) == 11:
            d10 = digits[1:]
            return f"+91 {d10[:5]} {d10[5:]}", d10
        if len(digits) == 10 and digits[0] in "6789":
            return f"+91 {digits[:5]} {digits[5:]}", digits
        return raw[:40], digits[-10:]
    if cc == "US":
        d10 = digits[1:] if digits.startswith("1") and len(digits) == 11 else digits
        if len(d10) == 10:
            return f"+1 ({d10[:3]}) {d10[3:6]}-{d10[6:]}", d10
        return raw[:40], digits[-10:]

    prefix = DIAL_CODE.get(cc, "")
    norm = digits[-10:] if len(digits) >= 10 else digits
    formatted = raw if raw.startswith("+") else (f"{prefix} {digits}" if prefix else raw)
    return formatted[:48], norm


def clean_website(url: str) -> str:
    s = str(url or "").strip()
    if not s or JUNK_SITE_RE.search(s):
        return ""
    if not s.startswith(("http://", "https://")):
        s = f"https://{s}"
    return s[:280]


def clean_email(email: str) -> str:
    s = str(email or "").strip().lower()
    if not s or "@" not in s or any(
        b in s for b in (
            "example.com", "domain.com", "youremail.com", "your@email.com",
            "name@domain", "user@example", "test@test", "sentry.",
            "wixpress.", "noreply@", ".png", ".jpg", ".webp",
        )
    ):
        return ""
    return s[:160]


_GENERIC_ZONE_TOKENS = {"mandal", "taluk", "tehsil", "district", "subdistrict", "india", "andhra pradesh", "telangana", "town", "city", "village", "ward"}


def canonicalize_zone(raw_zone: str, address: str = "", district: str = "") -> str:
    z = re.sub(r"\s+", " ", str(raw_zone or "")).strip(" ,-|")
    if z:
        z = re.sub(r"^\d{1,3}\s+", "", z).strip()
        if z.lower() in _GENERIC_ZONE_TOKENS:
            z = ""
        elif re.match(r"^(opp|opposite|near|beside|behind|back side|door no|d\.?no|plot)\b", z, re.I) or len(z) > 36:
            addr_parts = [p.strip() for p in str(address or "").split(",") if p.strip()]
            for part in addr_parts:
                if (
                    3 <= len(part) <= 30
                    and part.lower() not in _GENERIC_ZONE_TOKENS
                    and not re.search(r"(\d{5,6}|road|rd|floor|opp|near|beside|india|andhra|telangana|karnataka|tamil|maharashtra)", part, re.I)
                ):
                    return part[:60]
            if district:
                return district[:60]
    return (z or district or "")[:80]


INDIA_PIN_DIV_3DIGIT: Dict[str, tuple[str, str]] = {
    "110": ("Delhi", "New Delhi"),
    "400": ("Maharashtra", "Mumbai"), "411": ("Maharashtra", "Pune"), "440": ("Maharashtra", "Nagpur"),
    "500": ("Telangana", "Hyderabad"), "501": ("Telangana", "Rangareddy"), "502": ("Telangana", "Sangareddy"),
    "503": ("Telangana", "Nizamabad"), "504": ("Telangana", "Adilabad"), "505": ("Telangana", "Karimnagar"),
    "506": ("Telangana", "Warangal"), "507": ("Telangana", "Khammam"), "508": ("Telangana", "Suryapet"),
    "509": ("Telangana", "Mahabubnagar"),
    "515": ("Andhra Pradesh", "Anantapur"), "516": ("Andhra Pradesh", "Kadapa"),
    "517": ("Andhra Pradesh", "Tirupati"), "518": ("Andhra Pradesh", "Kurnool"),
    "520": ("Andhra Pradesh", "NTR Vijayawada"), "521": ("Andhra Pradesh", "Krishna"),
    "522": ("Andhra Pradesh", "Guntur"), "523": ("Andhra Pradesh", "Prakasam"),
    "524": ("Andhra Pradesh", "Nellore"), "530": ("Andhra Pradesh", "Visakhapatnam"),
    "531": ("Andhra Pradesh", "Anakapalli"), "532": ("Andhra Pradesh", "Srikakulam"),
    "533": ("Andhra Pradesh", "Kakinada"), "534": ("Andhra Pradesh", "Eluru"),
    "535": ("Andhra Pradesh", "Vizianagaram"),
    "560": ("Karnataka", "Bengaluru"), "570": ("Karnataka", "Mysuru"), "575": ("Karnataka", "Mangaluru"),
    "600": ("Tamil Nadu", "Chennai"), "641": ("Tamil Nadu", "Coimbatore"), "625": ("Tamil Nadu", "Madurai"),
}


def resolve_true_zone_and_state(
    address: str,
    raw_zone: str,
    claimed_state: str,
    pincode: str = "",
    district: str = "",
    pincode_lookup: Optional[Dict[str, tuple[str, str, str]]] = None,
) -> Dict[str, Any]:
    """
    3-Tier Offline PIN & Geo-Hub Auto-Assignment:
      1) Exact 6-digit India Post PIN table lookup (`india_pincodes` SQLite cache)
      2) 3-digit Postal Head Office Division Map (`508` -> Telangana/Suryapet, `522` -> AP/Guntur)
      3) 2-digit State Prefix + explicit address State/Town tokens
    Routes genuine out-of-bounds commercial leads cleanly into their TRUE State/District/Zone!
    """
    addr = str(address or "").strip()
    pin = str(pincode or "").strip()
    if not pin:
        m_pin = re.search(r"\b(\d{6})\b", addr)
        if m_pin:
            pin = m_pin.group(1)

    resolved_state = str(claimed_state or "").strip()
    resolved_district = str(district or "").strip()
    pin_taluk = ""
    routed = False

    # 1) Lookup #1: Exact 6-digit PIN lookup table
    if pin and pincode_lookup and pin in pincode_lookup:
        st, dist, tal = pincode_lookup[pin]
        if st and (not resolved_state or st.lower() != resolved_state.lower()):
            resolved_state = st
            routed = True
        if dist:
            resolved_district = dist
        if tal:
            pin_taluk = tal

    # 2) Lookup #2: 3-digit India Post division map
    if not routed and pin and len(pin) == 6 and pin[:3] in INDIA_PIN_DIV_3DIGIT:
        div_st, div_dist = INDIA_PIN_DIV_3DIGIT[pin[:3]]
        if not resolved_state or div_st.lower() != resolved_state.lower():
            resolved_state = div_st
            routed = True
        if not resolved_district:
            resolved_district = div_dist

    # 3) Fallback: 2-digit prefix resolves true Indian State deterministically
    if not routed and pin and len(pin) == 6 and pin[:2] in INDIA_PIN_PREFIX_STATE:
        pin_state = INDIA_PIN_PREFIX_STATE[pin[:2]]
        if not resolved_state or pin_state.lower() != resolved_state.lower():
            resolved_state = pin_state
            routed = True

    # 4) Explicit state name token inside address overrides mismatch
    addr_low = addr.lower()
    for st_key in STATE_GEO_BOUNDS:
        if f", {st_key}" in addr_low or re.search(rf"\b{re.escape(st_key)}\b", addr_low):
            if st_key != resolved_state.lower():
                resolved_state = st_key.title()
                routed = True
            break

    # 5) Snap canonical zone from address or exact taluk when routed
    resolved_zone = pin_taluk or canonicalize_zone(raw_zone, addr, district=resolved_district)
    if routed and addr and not pin_taluk:
        parts = [p.strip() for p in addr.split(",") if p.strip()]
        for i in range(len(parts) - 1, -1, -1):
            token = re.sub(r"\d{6}", "", parts[i]).strip()
            if token and resolved_state.lower() not in token.lower() and not re.search(r"^(india|andhra|telangana|karnataka|tamil|maharashtra|near|opp)", token, re.I) and len(token) <= 32:
                resolved_zone = canonicalize_zone(token, addr, district=token)
                break

    return {
        "resolved_state": resolved_state,
        "resolved_district": resolved_district,
        "resolved_zone": resolved_zone,
        "resolved_pincode": pin,
        "routed_to_true_zone": routed,
    }


def infer_business_intent(category: str, name: str = "") -> str:
    text = f"{category} {name}".lower()
    if any(k in text for k in ("event", "wedding", "banquet", "mandapam", "cater", "tent house", "florist", "photographer", "bridal", "dj")):
        return "Event, Wedding & Hospitality"
    if any(k in text for k in ("hospital", "clinic", "doctor", "dental", "diagnostic", "pathology", "pharma", "medical")):
        return "Healthcare & Medical Practice"
    if any(k in text for k in ("jewel", "showroom", "store", "shop", "supermarket", "saree", "garment", "furniture")):
        return "Product Store / Showroom"
    if any(k in text for k in ("factory", "mill", "manufactur", "wholesale", "distributor", "trader", "agency")):
        return "Manufacturer / Wholesaler"
    if any(k in text for k in ("software", "saas", "it ", "tech", "consulting", "lawyer", "advocate", "chartered", "architect", "insurance")):
        return "B2B Tech & Professional Firm"
    if any(k in text for k in ("school", "college", "university", "coaching", "institute", "academy", "training")):
        return "Education & Training Institute"
    return "Commercial Business & Service"


def compute_lead_quality(
    name: str,
    phone: str,
    email: str,
    website: str,
    address: str,
    lat: Any = 0.0,
    lng: Any = 0.0,
) -> float:
    score = 10.0 if name else 0.0
    if phone:
        score += 35.0
    if email:
        score += 25.0
    if website:
        score += 15.0
    if address and not re.match(r"^[a-z\s]+,\s*[a-z\s]+district$", address.strip(), re.I):
        score += 10.0
    try:
        if float(lat or 0.0) != 0.0 and float(lng or 0.0) != 0.0:
            score += 5.0
    except Exception:
        pass
    return round(min(100.0, score), 1)


def assess_lead_genuineness(
    record: Dict[str, Any],
    target_state: str = "",
    pincode_lookup: Optional[Dict[str, tuple[str, str, str]]] = None,
) -> Dict[str, Any]:
    """
    Validates true business genuineness (rejecting fake/empty social stubs, HTML junk, closed places)
    and auto-routes legitimate out-of-bounds commercial leads to their exact true State & Zone
    instead of discarding them!
    """
    name = str(record.get("name") or "").strip()
    phone = str(record.get("phone") or "").strip()
    email = str(record.get("email") or "").strip()
    website = str(record.get("website") or "").strip()
    address = str(record.get("address") or "").strip()
    zone = str(record.get("zone") or "").strip()
    state = str(target_state or record.get("state") or "").strip()
    source = str(record.get("source_engine") or record.get("source") or "").lower()
    raw_extra = record.get("raw_json")
    rj: Dict[str, Any] = {}
    if isinstance(raw_extra, str) and raw_extra.startswith("{"):
        try:
            rj = json.loads(raw_extra)
        except Exception:
            rj = {}
    elif isinstance(raw_extra, dict):
        rj = raw_extra

    lat = record.get("lat") if record.get("lat") not in (None, "", 0, 0.0) else rj.get("lat")
    lng = record.get("lng") if record.get("lng") not in (None, "", 0, 0.0) else rj.get("lng")
    pin = str(record.get("pincode") or rj.get("pincode") or rj.get("postalCode") or "").strip()
    bs = str(record.get("businessStatus") or rj.get("businessStatus") or "").upper()
    has_gps = False
    flat = flng = 0.0
    try:
        flat = float(lat or 0.0)
        flng = float(lng or 0.0)
        has_gps = (flat != 0.0 and flng != 0.0)
    except Exception:
        has_gps = False

    reasons: List[str] = []
    if not name or len(name) < 2:
        reasons.append("blank_or_short_name")
    if JUNK_NAME_RE.search(name):
        reasons.append("html_or_article_junk")
    if bs and bs not in ("OPERATIONAL", ""):
        reasons.append(f"non_operational:{bs}")
    if not phone and not website and not email and not has_gps:
        reasons.append("zero_contact_zero_gps_stub")
    if source.startswith(("social_", "deep_web")) and not phone and not website and not has_gps:
        reasons.append("unverified_social_stub")
    if address and re.match(r"^[a-z\s]+,\s*[a-z\s]+district$", address.strip(), re.I) and not phone and not has_gps:
        reasons.append("hardcoded_stub_address")

    route_info = resolve_true_zone_and_state(
        address, zone, state,
        pincode=pin,
        district=str(record.get("district") or rj.get("district") or ""),
        pincode_lookup=pincode_lookup,
    )
    resolved_state = route_info["resolved_state"] or state
    resolved_zone = route_info["resolved_zone"] or zone
    pin = route_info["resolved_pincode"] or pin
    routed_oob = bool(route_info["routed_to_true_zone"])

    zone_match = bool(
        resolved_zone and (
            resolved_zone.lower() in address.lower()
            or resolved_zone.lower() in str(record.get("city") or rj.get("city") or "").lower()
            or resolved_zone.lower() in str(record.get("district") or rj.get("district") or "").lower()
            or routed_oob
        )
    )

    qscore = compute_lead_quality(name, phone, email, website, address, flat, flng)
    if zone_match and has_gps:
        qscore = min(100.0, qscore + 5.0)
    if reasons:
        qscore = min(qscore, 25.0)

    is_genuine = len(reasons) == 0 and (bool(phone) or bool(website) or bool(email) or has_gps)
    return {
        "is_genuine": is_genuine,
        "genuineness_score": round(qscore, 1),
        "reject_reasons": reasons,
        "zone_match_verified": zone_match,
        "routed_to_true_zone": routed_oob,
        "resolved_state": resolved_state,
        "resolved_zone": resolved_zone,
        "business_intent": infer_business_intent(str(record.get("category") or ""), name),
        "lat": flat if has_gps else None,
        "lng": flng if has_gps else None,
        "pincode": pin,
    }


def clean_lead_record(
    raw: Dict[str, Any],
    default_country: str = "IN",
    default_state: str = "",
    default_zone: str = "",
    default_category: str = "",
    pincode_lookup: Optional[Dict[str, tuple[str, str, str]]] = None,
) -> Dict[str, Any]:
    cc = str(raw.get("country") or default_country or "IN").upper().strip()
    name = re.sub(r"\s+", " ", str(raw.get("name") or "")).strip(" -|,")
    raw_phone = str(raw.get("mobilePhone") or raw.get("phone") or "").strip()
    formatted_phone, phone_norm = repair_phone(raw_phone, cc)
    email = clean_email(str(raw.get("email") or ""))
    website = clean_website(str(raw.get("website") or ""))
    address = re.sub(r"\s+", " ", str(raw.get("address") or "")).strip()
    state = str(raw.get("state") or default_state or "").strip()
    district = str(raw.get("district") or "").strip()
    zone = canonicalize_zone(str(raw.get("zone") or default_zone or ""), address, district=district)
    category = str(raw.get("category") or default_category or "").strip()

    whatsapp_link = str(raw.get("whatsappLink") or "").strip()
    if whatsapp_link:
        wa_digits = re.sub(r"\D+", "", whatsapp_link)
        if not wa_digits or wa_digits in FAKE_PHONE_SEQS or wa_digits[-10:] in FAKE_PHONE_SEQS:
            whatsapp_link = ""
    if not whatsapp_link and cc == "IN" and len(phone_norm) == 10 and phone_norm[0] in "6789":
        whatsapp_link = f"https://wa.me/91{phone_norm}"

    merged = {
        **raw,
        "country": cc,
        "state": state,
        "zone": zone,
        "category": category,
        "name": name[:240],
        "phone": formatted_phone,
        "phone_normalized": phone_norm,
        "whatsappLink": whatsapp_link,
        "email": email,
        "website": website,
        "address": address[:360],
    }
    audit = assess_lead_genuineness(merged, target_state=state, pincode_lookup=pincode_lookup)
    # Apply OOB true-zone routing automatically when a genuine lead's address/PIN belongs to its exact zone/state
    if audit["routed_to_true_zone"] and audit["is_genuine"]:
        merged["origin_scan_state"] = state
        merged["origin_scan_zone"] = zone
        merged["state"] = audit["resolved_state"] or state
        merged["zone"] = audit["resolved_zone"] or zone
        if route_dist := str(merged.get("district") or "").strip():
            pass
    merged["quality_score"] = audit["genuineness_score"]
    merged["is_genuine"] = audit["is_genuine"]
    merged["genuineness_reasons"] = audit["reject_reasons"]
    merged["zone_match_verified"] = audit["zone_match_verified"]
    merged["routed_to_true_zone"] = audit["routed_to_true_zone"]
    merged["business_intent"] = audit["business_intent"]
    if audit["pincode"] and not merged.get("pincode"):
        merged["pincode"] = audit["pincode"]
    if audit["lat"] is not None and not merged.get("lat"):
        merged["lat"] = audit["lat"]
    if audit["lng"] is not None and not merged.get("lng"):
        merged["lng"] = audit["lng"]
    return merged
