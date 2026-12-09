"""
windows-cluster/lead_cleaner.py
Commercial Lead Auto-Cleaner & Normalizer:
Repairs phone country prefixes (IN, US, GB, AU, AE), strips directory/WhatsApp junk URLs,
normalizes business capitalization & whitespace, and computes completeness quality scores.
"""

from __future__ import annotations

import re
from typing import Any, Dict


JUNK_SITE_RE = re.compile(
    r"(justdial\.com|indiamart\.com|sulekha\.com|yellowpages\.|yelp\.com|wa\.me/|whatsapp\.com|facebook\.com/sharer|bit\.ly)",
    re.I,
)
DIAL_CODE = {"IN": "+91", "US": "+1", "GB": "+44", "AU": "+61", "AE": "+971"}


def repair_phone(phone: str, country: str = "IN") -> tuple[str, str]:
    raw = str(phone or "").strip()
    if not raw:
        return "", ""
    digits = re.sub(r"\D+", "", raw)
    if len(digits) < 7 or len(set(digits)) <= 2:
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
    if not s or "@" not in s or any(b in s for b in ("example.com", "sentry.", "wixpress.", "noreply@", ".png", ".jpg")):
        return ""
    return s[:160]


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
    if address:
        score += 10.0
    try:
        if float(lat or 0.0) != 0.0 and float(lng or 0.0) != 0.0:
            score += 5.0
    except Exception:
        pass
    return round(min(100.0, score), 1)


def clean_lead_record(raw: Dict[str, Any], default_country: str = "IN", default_state: str = "", default_zone: str = "", default_category: str = "") -> Dict[str, Any]:
    cc = str(raw.get("country") or default_country or "IN").upper().strip()
    name = re.sub(r"\s+", " ", str(raw.get("name") or "")).strip(" -|,")
    raw_phone = str(raw.get("mobilePhone") or raw.get("phone") or "").strip()
    formatted_phone, phone_norm = repair_phone(raw_phone, cc)
    email = clean_email(str(raw.get("email") or ""))
    website = clean_website(str(raw.get("website") or ""))
    address = re.sub(r"\s+", " ", str(raw.get("address") or "")).strip()
    state = str(raw.get("state") or default_state or "").strip()
    zone = str(raw.get("zone") or default_zone or "").strip()
    category = str(raw.get("category") or default_category or "").strip()
    qscore = compute_lead_quality(name, formatted_phone, email, website, address, raw.get("lat"), raw.get("lng"))
    return {
        **raw,
        "country": cc,
        "state": state,
        "zone": zone,
        "category": category,
        "name": name[:240],
        "phone": formatted_phone,
        "phone_normalized": phone_norm,
        "email": email,
        "website": website,
        "address": address[:360],
        "quality_score": qscore,
    }
