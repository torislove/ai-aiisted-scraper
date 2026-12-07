"""
server/python/gmap_rpc.py
High-Speed Parallel Google Maps `tbm=map` Paginator, Place Lookup, JustDial TLS & YellowPages TLS.
Uses curl_cffi Chrome impersonation + ThreadPoolExecutor with zero Chromium browsers.
"""

import base64
import json
import re
import threading
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

try:
    from curl_cffi import requests as curl_requests
except ImportError:
    curl_requests = None

try:
    import primp
except ImportError:
    primp = None

try:
    from bs4 import BeautifulSoup
except ImportError:
    BeautifulSoup = None

try:
    import phonenumbers
except ImportError:
    phonenumbers = None

try:
    import h3
except ImportError:
    h3 = None

COUNTRY_GL_HL = {
    "IN": ("in", "en"),
    "US": ("us", "en"),
    "GB": ("gb", "en"),
    "UK": ("gb", "en"),
    "AU": ("au", "en"),
    "CA": ("ca", "en"),
    "DE": ("de", "de"),
    "FR": ("fr", "fr"),
    "AE": ("ae", "en"),
    "SG": ("sg", "en"),
    "NZ": ("nz", "en"),
    "IE": ("ie", "en"),
}

COUNTRY_DEFAULT_COORDS = {
    "IN": (19.0760, 72.8777),
    "US": (40.7128, -74.0060),
    "GB": (51.5074, -0.1278),
    "AU": (-33.8688, 151.2093),
    "CA": (43.6532, -79.3832),
    "DE": (52.5200, 13.4050),
    "FR": (48.8566, 2.3522),
    "AE": (25.2048, 55.2708),
    "SG": (1.3521, 103.8198),
    "NZ": (-36.8485, 174.7633),
    "IE": (53.3498, -6.2603),
}


_TLS_LOCAL = threading.local()


def _get_session(impersonate="chrome"):
    if curl_requests is None:
        return None
    cache = getattr(_TLS_LOCAL, "sessions", None)
    if cache is None:
        cache = {}
        _TLS_LOCAL.sessions = cache
    sess = cache.get(impersonate)
    if sess is None:
        sess = curl_requests.Session(impersonate=impersonate)
        cache[impersonate] = sess
    return sess


def _get_primp_client(impersonate="chrome", impersonate_os="windows"):
    if primp is None:
        return None
    key = f"{impersonate}:{impersonate_os}"
    cache = getattr(_TLS_LOCAL, "primp_clients", None)
    if cache is None:
        cache = {}
        _TLS_LOCAL.primp_clients = cache
    client = cache.get(key)
    if client is None:
        client = primp.Client(impersonate=impersonate, impersonate_os=impersonate_os)
        cache[key] = client
    return client


def _http_get(url, timeout=6):
    is_jd = "justdial.com" in str(url).lower()
    for attempt in range(2 if is_jd else 1):
        imp = "chrome124" if attempt > 0 else "chrome"
        try:
            if curl_requests is not None:
                sess = _get_session(imp)
                r = sess.get(url, timeout=timeout)
                if r.status_code == 200 and not (is_jd and len(r.text or "") < 500):
                    return r.text
            if primp is not None:
                p_client = _get_primp_client(imp, "windows")
                r2 = p_client.get(url, timeout=timeout)
                if r2.status_code == 200 and not (is_jd and len(r2.text or "") < 500):
                    return r2.text
        except Exception:
            pass
    return ""


_IN_MOBILE_FALLBACK_RE = re.compile(r'(?:(?:\+|00)?91|0)[\s.-]*([6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{9})\b')
_PHONE_CHAR_ONLY_RE = re.compile(r'^\s*(?:tel:\s*)?(?:\+|00)?[\d\s\-().]{7,24}\s*$', re.I)


def _is_phantom_or_dummy_digits(digits):
    d = re.sub(r"\D", "", str(digits or ""))
    if not d or len(d) < 7:
        return True
    # T9 vanity signature for English word "reviews" (7-3-8-4-3-9-7) decoded by libphonenumber
    if d.endswith("7384397"):
        return True
    if "00000" in d or re.match(r"^(\d)\1{6,}$", d[-10:]):
        return True
    return False


def _extract_phones_from_place(p, country="IN"):
    phones = []
    seen = set()
    cc = str(country or "IN").upper()

    def add_phone(val):
        s = str(val or "").replace("tel:", "").strip()
        if not s or len(s) < 7 or len(s) > 28:
            return
        # Never allow free-form alpha words ("197 reviews", CSS/IDs) to be T9 vanity-decoded
        if re.search(r"[a-zA-Z]", s):
            return
        all_digits = re.sub(r"\D", "", s)
        if _is_phantom_or_dummy_digits(all_digits):
            return
        if phonenumbers is not None:
            try:
                parsed = phonenumbers.parse(s, cc)
                if not phonenumbers.is_valid_number(parsed):
                    return
                reg = str(phonenumbers.region_code_for_number(parsed) or "").upper()
                if cc == "IN" and reg and reg != "IN":
                    return
                if cc != "IN" and reg == "IN":
                    return
            except Exception:
                pass
        digits = all_digits[-10:]
        if not digits or len(digits) < 7 or digits in seen:
            return
        seen.add(digits)
        phones.append(s)

    if len(p) > 178 and isinstance(p[178], list):
        for entry in p[178]:
            if isinstance(entry, list) and entry:
                if len(entry) > 1 and isinstance(entry[1], list):
                    for fmt in entry[1]:
                        if isinstance(fmt, list) and fmt and isinstance(fmt[0], str):
                            add_phone(fmt[0])
                add_phone(entry[0])
                if len(entry) > 3:
                    add_phone(entry[3])

    def walk(obj, depth=0):
        if depth > 6:
            return
        if isinstance(obj, str):
            if obj.startswith("tel:"):
                add_phone(obj)
            elif not obj.startswith("http") and _PHONE_CHAR_ONLY_RE.match(obj):
                if phonenumbers is not None:
                    try:
                        parsed = phonenumbers.parse(obj, cc)
                        if phonenumbers.is_valid_number(parsed):
                            add_phone(phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164))
                            return
                    except Exception:
                        pass
                if cc == "IN":
                    m = _IN_MOBILE_FALLBACK_RE.search(obj)
                    if m:
                        add_phone(m.group(0))
        elif isinstance(obj, list):
            for x in obj:
                walk(x, depth + 1)

    walk(p)
    return phones


def _extract_business_status(p):
    """Detects Permanently/Temporarily closed markers in Google Maps protobuf arrays."""
    try:
        blob = json.dumps(p[:90] if len(p) > 90 else p, ensure_ascii=False).lower()
        if "permanently closed" in blob:
            return "CLOSED_PERMANENTLY"
        if "temporarily closed" in blob:
            return "CLOSED_TEMPORARILY"
    except Exception:
        pass
    return "OPERATIONAL"


def _parse_gmap_items(raw_text, country="IN", default_category=""):
    if not raw_text:
        return []
    clean = raw_text.lstrip(")]}'\n ")
    try:
        data = json.loads(clean)
    except Exception:
        return []

    items = data[0][1] if isinstance(data, list) and data and isinstance(data[0], list) and len(data[0]) > 1 and isinstance(data[0][1], list) else []
    places = []
    for entry in items:
        if not isinstance(entry, list) or len(entry) < 15 or not isinstance(entry[14], list):
            continue
        p = entry[14]
        name = str(p[11]).strip() if len(p) > 11 and p[11] else ""
        if not name:
            continue
        b_status = _extract_business_status(p)
        if b_status == "CLOSED_PERMANENTLY":
            continue

        phones = _extract_phones_from_place(p, country)
        primary_phone = phones[0] if phones else ""
        # Prefer +91 / 0-prefixed mobile or intl (+...) phone as primary if present
        for ph in phones:
            digits_only = re.sub(r"\D", "", ph)
            if str(country or "IN").upper() == "IN" and (
                (len(digits_only) == 11 and digits_only.startswith("0") and digits_only[1] in "6789")
                or (len(digits_only) == 12 and digits_only.startswith("91") and digits_only[2] in "6789")
                or (len(digits_only) == 10 and digits_only[0] in "6789")
            ):
                primary_phone = ph
                break
            if ph.startswith("+"):
                primary_phone = ph
                break

        website = str(p[7][0]).strip() if len(p) > 7 and isinstance(p[7], list) and p[7] and isinstance(p[7][0], str) else ""
        lat = p[9][2] if len(p) > 9 and isinstance(p[9], list) and len(p[9]) > 3 else None
        lng = p[9][3] if len(p) > 9 and isinstance(p[9], list) and len(p[9]) > 3 else None
        place_id = str(p[78]).strip() if len(p) > 78 and isinstance(p[78], str) else ""
        cats = p[13] if len(p) > 13 and isinstance(p[13], list) else []
        category = str(cats[0]).strip() if cats else ""
        locality = str(p[14]).strip() if len(p) > 14 and isinstance(p[14], str) else ""

        addr_parts = [str(x).strip() for x in p[2]] if len(p) > 2 and isinstance(p[2], list) else []
        address = ", ".join([a for a in addr_parts if a])
        if not address and len(p) > 18 and isinstance(p[18], str):
            address = p[18].replace(name, "").lstrip(", ").strip()

        rating = None
        reviews_count = None
        if len(p) > 4 and isinstance(p[4], list):
            if len(p[4]) > 7 and isinstance(p[4][7], (int, float)):
                rating = float(p[4][7])
            if len(p[4]) > 8 and isinstance(p[4][8], (int, float)):
                reviews_count = int(p[4][8])

        maps_link = f"https://www.google.com/maps/place/?q=place_id:{place_id}" if place_id else (
            f"https://www.google.com/maps/search/?api=1&query={urllib.parse.quote(name + ' ' + locality)}"
        )

        # Extract authentic business photo from Google Maps protobuf p[157]
        raw_photo = str(p[157]).strip() if len(p) > 157 and isinstance(p[157], str) and p[157].startswith("http") else ""
        photo = ""
        if raw_photo:
            photo = re.sub(r"/s\d+-[a-z0-9-]+/", "/s400-p-k-no-ns-nd/", raw_photo)
            photo = re.sub(r"(=s\d+.*$)", "=w400-h300-k-no", photo)
            if "/s44-" in photo:
                photo = photo.replace("/s44-", "/s400-")

        domain = ""
        if website:
            try:
                parsed_u = urllib.parse.urlparse(website if "://" in website else f"http://{website}")
                domain = (parsed_u.netloc or "").lower().split(":")[0]
                if domain.startswith("www."):
                    domain = domain[4:]
            except Exception:
                domain = ""
        logo = f"https://www.google.com/s2/favicons?domain={domain}&sz=128" if domain else photo

        places.append({
            "name": name,
            "phone": primary_phone,
            "phones": phones,
            "website": website,
            "address": address,
            "locality": locality,
            "lat": lat,
            "lng": lng,
            "rating": rating,
            "reviewsCount": reviews_count,
            "businessStatus": b_status,
            "placeId": place_id,
            "mapsLink": maps_link,
            "category": category,
            "country": country.upper(),
            "photo": photo,
            "logo": logo,
            "photos": [photo] if photo else [],
            "source": "gmap_direct_rpc",
        })
    return places


def _fetch_gmap_offset(query, lat, lng, country="IN", offset=0, radius_m=12000):
    cc = str(country or "IN").upper()
    gl, hl = COUNTRY_GL_HL.get(cc, ("in", "en"))
    if lat is None or lng is None:
        lat, lng = COUNTRY_DEFAULT_COORDS.get(cc, (19.0760, 72.8777))
    pb = f"!4m12!1m3!1d{int(max(3000, radius_m))}!2d{lng}!3d{lat}!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!7i20!8i{int(offset)}!10b1!12m8!1m1!18b1!2m3!5m1!6e2!20e3!10b1!16b1!19m4!2m3!1i360!2i120!4i8"
    url = f"https://www.google.com/search?tbm=map&authuser=0&hl={hl}&gl={gl}&pb={pb}&q={urllib.parse.quote(query)}"
    raw = _http_get(url, timeout=6)
    return _parse_gmap_items(raw, cc, query)


def scrape_gmap_paginated(query, lat=None, lng=None, country="IN", max_pages=6, radius_m=12000):
    if not query or curl_requests is None:
        return []
    pages = max(1, min(7, int(max_pages)))
    all_places = []
    seen = set()

    def collect(batches):
        added = 0
        for batch in batches:
            for item in batch:
                key = item.get("placeId") or f"{item['name'].lower()}::{(item.get('phone') or '')}"
                if key in seen:
                    continue
                seen.add(key)
                all_places.append(item)
                added += 1
        return added

    # Fast-Path Adaptive Stage 1: fetch offset 0 first (~150-350ms).
    # If page 0 has < 12 results, the zone is already exhausted. Early-exit saves 60% latency & zero empty calls.
    res0 = _fetch_gmap_offset(query, lat, lng, country, 0, radius_m)
    count0 = collect([res0])
    if count0 < 12 or pages <= 1:
        return all_places

    # Dense Zone Expansion: parallel fetch offsets 20..N when zone is saturated
    deeper_offsets = [i * 20 for i in range(1, pages)]
    with ThreadPoolExecutor(max_workers=min(4, len(deeper_offsets))) as pool:
        deep_res = list(pool.map(lambda off: _fetch_gmap_offset(query, lat, lng, country, off, radius_m), deeper_offsets))
    collect(deep_res)

    # Adaptive H3 Cell Subdivision: when dense metros saturate near ~95+ results, sweep 6 child hex centers
    if h3 is not None and lat is not None and lng is not None and len(all_places) >= 90 and pages >= 4:
        try:
            center_cell = h3.latlng_to_cell(float(lat), float(lng), 7)
            ring = [c for c in h3.grid_ring(center_cell, 1) if c != center_cell][:6]
            sub_centers = [h3.cell_to_latlng(c) for c in ring]
            with ThreadPoolExecutor(max_workers=min(3, len(sub_centers))) as pool:
                sub_res = list(pool.map(lambda pt: _fetch_gmap_offset(query, pt[0], pt[1], country, 0, max(2500, int(radius_m // 2))), sub_centers))
            collect(sub_res)
        except Exception:
            pass

    return all_places


def _rescue_place_page_phones(place_id, country="IN"):
    if not place_id:
        return []
    cc = str(country or "IN").upper()
    gl, hl = COUNTRY_GL_HL.get(cc, ("in", "en"))
    url = f"https://www.google.com/maps/place/?q=place_id:{urllib.parse.quote(place_id)}&hl={hl}&gl={gl}"
    html = _http_get(url, timeout=6)
    if not html:
        return []
    found = []
    for m in re.findall(r'tel:([^"\'\s<>]+)', html, re.I):
        if m not in found:
            found.append(m)
    if cc == "IN":
        for m in re.findall(r'(?:(?:\+|00)?91|0)[\s.-]*[6-9]\d{4}[\s.-]?\d{5}', html):
            if m not in found:
                found.append(m)
    elif cc == "GB":
        for m in re.findall(r'(?:\+44\s?|0)(?:20|1\d{2,3}|7\d{3}|8\d{2})[\s.-]?\d{3,4}[\s.-]?\d{3,4}', html):
            if m not in found:
                found.append(m)
    return found[:5]


def _pick_best_place(items, name, place_id):
    if not items:
        return None
    target_tokens = set(re.findall(r"[a-z0-9]{3,}", name.lower()))
    best = items[0]
    best_score = -1
    for item in items[:5]:
        if place_id and item.get("placeId") == place_id:
            return item
        cand_tokens = set(re.findall(r"[a-z0-9]{3,}", item["name"].lower()))
        score = len(target_tokens & cand_tokens) + (2 if item.get("phone") else 0)
        if score > best_score:
            best_score = score
            best = item
    return best


def lookup_gmap_place(name, locality="", city="", lat=None, lng=None, country="IN", place_id=""):
    if (not name and not place_id) or curl_requests is None:
        return None
    q_primary = " ".join([x for x in [name, locality, city] if x]).strip()
    items = _fetch_gmap_offset(q_primary, lat, lng, country, 0, 15000) if q_primary else []
    best = _pick_best_place(items, name, place_id)

    # Fallback retry without locality (e.g. mismatched OSM locality like Chelsea vs Kensington W2)
    if (not best or not best.get("phone")) and locality and city:
        q_city = f"{name} {city}".strip()
        if q_city.lower() != q_primary.lower():
            city_items = _fetch_gmap_offset(q_city, lat, lng, country, 0, 20000)
            alt_best = _pick_best_place(city_items, name, place_id)
            if alt_best and (alt_best.get("phone") or not best):
                best = alt_best

    pid = (best.get("placeId") if best else "") or place_id
    if pid and (not best or not best.get("phone")):
        extra_phones = _rescue_place_page_phones(pid, country)
        if extra_phones:
            if not best:
                best = {"name": name, "placeId": pid, "phones": extra_phones, "phone": extra_phones[0], "country": str(country).upper(), "source": "gmap_direct_rpc"}
            else:
                merged = list(dict.fromkeys((best.get("phones") or []) + extra_phones))
                best["phones"] = merged
                if not best.get("phone"):
                    best["phone"] = merged[0]
    if not best:
        return None
    return best if (best.get("phone") or best.get("website") or best.get("mapsLink")) else None


def _jd_slug(text):
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-zA-Z0-9]+", "-", str(text or "").strip()))


def _parse_justdial_next_data_rows(html, city, category, zone=""):
    import json as _json
    m = re.search(r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>([\s\S]*?)</script>', html or "", re.I)
    if not m:
        return [], 0
    try:
        nd = _json.loads(m.group(1))
        ld = nd.get("props", {}).get("pageProps", {}).get("listData", {}) or {}
        rows = ld.get("results", {}).get("data", []) or []
        total = int(ld.get("totalNumberofResults") or 0) if str(ld.get("totalNumberofResults") or "").isdigit() else 0
    except Exception:
        return [], 0

    out = []
    for row in rows:
        if not isinstance(row, list) or len(row) < 16:
            continue
        name = str(row[1] or "").strip()
        if not name or len(name) < 2 or re.match(r"^(?:results|sponsored|top results)$", name, re.I):
            continue
        docid = str(row[0] or "").strip()
        r23 = row[23] if len(row) > 23 and isinstance(row[23], dict) else {}
        r51 = row[51] if len(row) > 51 and isinstance(row[51], dict) else {}
        raw_phones = [row[15], r23.get("m"), r23.get("t"), r23.get("l"), r51.get("contactdial"), r51.get("contactdisplay")]
        phones = [p.strip() for v in raw_phones if v for p in re.split(r"[,;\n|/]+", str(v)) if len(p.strip()) >= 7]
        phone = phones[0] if phones else ""
        addr = str(row[3] or "").strip()
        area = str(row[12] or zone or city).strip()
        raw_site = next((u for u in (row[28] if len(row) > 28 else "", row[36] if len(row) > 36 else "", r51.get("website"), r51.get("url")) if isinstance(u, str) and u.startswith("http") and "justdial.com" not in u.lower()), "")
        thumb = next((u for u in (row[19] if len(row) > 19 else "", row[18] if len(row) > 18 else "", r51.get("thumbnail")) if isinstance(u, str) and u.startswith("http")), "")
        lat = float(row[4]) if row[4] not in (None, "", 0, "0") and re.match(r"^-?\d+(\.\d+)?$", str(row[4])) else None
        lng = float(row[5]) if row[5] not in (None, "", 0, "0") and re.match(r"^-?\d+(\.\d+)?$", str(row[5])) else None
        rating = float(row[7]) if row[7] not in (None, "") and re.match(r"^\d+(\.\d+)?$", str(row[7])) else None
        rev_raw = row[16] or (row[20] if len(row) > 20 else "")
        reviews = int(rev_raw) if str(rev_raw).isdigit() else None
        out.append({
            "jdDocId": docid,
            "name": name,
            "phone": phone,
            "phones": phones,
            "website": raw_site,
            "address": f"{addr}, {city}" if addr else f"{area}, {city}",
            "locality": area or city,
            "city": city,
            "country": "IN",
            "lat": lat,
            "lng": lng,
            "category": str(row[14] or "").strip(),
            "matchedSubcategory": category,
            "rating": rating,
            "reviewsCount": reviews,
            "photo": thumb,
            "logo": thumb,
            "photos": [thumb] if thumb else [],
            "source": "justdial_turbo",
            "_rawRow": row,
        })
    return out, total


def scrape_justdial_web_tls(category, city, max_pages=3, ncatid=None, zone=""):
    leads = []
    if not category or not city or curl_requests is None:
        return leads
    city_slug = _jd_slug(city)
    cat_slug = _jd_slug(category)
    zone_slug = _jd_slug(zone)
    seen = set()

    def build_url(page_no):
        base = f"https://www.justdial.com/{city_slug}/{cat_slug}-in-{zone_slug}" if (zone_slug and zone_slug.lower() != city_slug.lower()) else f"https://www.justdial.com/{city_slug}/{cat_slug}"
        nct = f"/nct-{ncatid}" if ncatid else ""
        return f"{base}{nct}?page={page_no}"

    def fetch_page(page_no):
        url = build_url(page_no)
        html = _http_get(url, timeout=9)
        if not html or len(html) < 500 or "__NEXT_DATA__" not in html:
            # Retry once with fresh impersonation when Akamai returns a 14-byte soft block
            html = _http_get(url, timeout=10)
        if not html:
            return []
        out, _ = _parse_justdial_next_data_rows(html, city, category, zone=zone)
        if out or not BeautifulSoup:
            return out
        soup = BeautifulSoup(html, "html.parser")
        for card in soup.select(".resultbox, .jsx-1647039535, li.cntanr"):
            name_el = card.select_one(".resultbox_title_anchor, .lng_cont_name, a.resultbox_title")
            if not name_el:
                continue
            name = name_el.get_text(strip=True)
            if not name or len(name) < 2:
                continue
            phone_el = card.select_one('.callcontent, .contact-info, a[href^="tel:"]')
            phone = ((phone_el.get("href") or "").replace("tel:", "").strip() or phone_el.get_text(strip=True)) if phone_el else ""
            addr_el = card.select_one(".resultbox_address, .cont_fl_addr, .address-info")
            address = addr_el.get_text(strip=True) if addr_el else city
            rating_el = card.select_one(".resultbox_totalrate, .star_val")
            r_txt = rating_el.get_text(strip=True) if rating_el else ""
            rating = float(r_txt) if re.match(r"^\d+(\.\d+)?$", r_txt) else None
            img_el = card.select_one("img.resultbox_image, img.comp-logo, img.thumb, .resultbox_image img, img[data-src]")
            img_url = (img_el.get("data-src") or img_el.get("src") or "") if img_el else ""
            if img_url.startswith("//"):
                img_url = "https:" + img_url
            out.append({
                "name": name, "phone": phone, "address": address,
                "locality": zone or city, "city": city, "country": "IN",
                "category": "", "matchedSubcategory": category, "rating": rating,
                "photo": img_url, "logo": img_url, "photos": [img_url] if img_url else [],
                "source": "justdial_tls",
            })
        return out

    capped_pages = max(1, min(18, int(max_pages)))
    with ThreadPoolExecutor(max_workers=min(4, capped_pages)) as pool:
        for batch in pool.map(fetch_page, range(1, capped_pages + 1)):
            if not batch:
                continue
            for item in batch:
                k = item.get("jdDocId") or f"{item['name'].lower()}::{item['phone']}"
                if k not in seen:
                    seen.add(k)
                    leads.append(item)
    return leads


def _clean_yp_phone(raw):
    s = re.sub(r'^(?:phone\s*number|tel|call)[:\s]*', '', str(raw or ''), flags=re.I).strip()
    return re.split(r'\s+(?:get\s*directions|website|map)\b', s, maxsplit=1, flags=re.I)[0].strip()


def _clean_yp_addr(raw):
    s = str(raw or '').strip()
    s = re.sub(r'\s*(?:get\s*directions|view\s*map|show\s*map)\s*$', '', s, flags=re.I).strip()
    return s


def _unwrap_yp_website(href):
    h = str(href or '').strip()
    if not h or 'google.com/maps' in h or 'maps.google.' in h:
        return ''
    if 'gourl?' in h or 'redirect=' in h:
        try:
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(h).query)
            for k in ('redirect', 'url', 'target', 'dest'):
                if qs.get(k):
                    return qs[k][0]
        except Exception:
            pass
    if 'yellowpages.ca/' in h or 'yellowpages.com/' in h:
        return ''
    return h


def scrape_yellowpages_paginated(category, city, state="", country="US", max_pages=3):
    leads = []
    if not category or not city or curl_requests is None or BeautifulSoup is None:
        return leads
    import json as _json
    clean_term = urllib.parse.quote(category)
    clean_loc = urllib.parse.quote(f"{city}, {state}".strip(", "))
    seen = set()

    def fetch_page(page_no):
        cc = str(country or "US").upper()
        if cc == "CA":
            url = f"https://www.yellowpages.ca/search/si/{page_no}/{clean_term}/{clean_loc}"
        else:
            url = f"https://www.yellowpages.com/search?search_terms={clean_term}&geo_location_terms={clean_loc}&page={page_no}"
        html = _http_get(url, timeout=9)
        if not html:
            return []
        soup = BeautifulSoup(html, "html.parser")
        out = []

        # 1. DOM business cards (organic + paid .phone/.adr + CA .listing)
        for item in soup.select(".result, .v-card, .srp-listing, .listing"):
            name_el = item.select_one(".business-name, .listing__name--link, h2 a, h3 a")
            if not name_el:
                continue
            name = name_el.get_text(" ", strip=True)
            if not name or len(name) < 2:
                continue
            tel_link = item.select_one('a[href^="tel:"]')
            phone_el = item.select_one(".phones, .phone, .mlr__item--phone .mlr__sub-text, .mlr__item--phone")
            raw_phone = (tel_link.get("href", "")[4:] if tel_link else "") or (phone_el.get_text(" ", strip=True) if phone_el else "")
            phone = _clean_yp_phone(raw_phone)
            street_el = item.select_one(".street-address, .adr, .listing__address--full, .listing__address")
            locality_el = item.select_one(".locality")
            addr_parts = [_clean_yp_addr(el.get_text(" ", strip=True)) for el in (street_el, locality_el) if el]
            addr = ", ".join([p for p in addr_parts if p]) or f"{city}, {state}".strip(", ")
            site_el = item.select_one("a.track-visit-website, a.listing__mlr__link--website, a.mlr__item__cta[href*='gourl'], a[data-analytics*='website']")
            website = _unwrap_yp_website(site_el.get("href", "") if site_el else "")
            cat_el = item.select_one(".categories a, .listing__headings a")
            raw_cat = cat_el.get_text(" ", strip=True) if cat_el else ""
            out.append({
                "name": name, "phone": phone, "address": addr,
                "locality": city, "city": city, "country": cc,
                "website": website, "category": raw_cat, "matchedSubcategory": category, "source": "yellowpages_tls",
            })

        # 2. JSON-LD LocalBusiness boost when cards lacked phone/website or top slots
        for script in soup.select('script[type="application/ld+json"]'):
            try:
                data = _json.loads(script.string or "")
                items = data if isinstance(data, list) else (data.get("itemListElement") or [data])
                for entry in items:
                    obj = entry.get("item", entry) if isinstance(entry, dict) else None
                    if not isinstance(obj, dict):
                        continue
                    name = str(obj.get("name") or "").strip()
                    if not name or len(name) < 2:
                        continue
                    phone = _clean_yp_phone(obj.get("telephone") or "")
                    website = _unwrap_yp_website(obj.get("sameAs") or obj.get("url") or "")
                    addr_obj = obj.get("address") if isinstance(obj.get("address"), dict) else {}
                    addr = ", ".join([str(addr_obj.get(k) or "").strip() for k in ("streetAddress", "addressLocality", "addressRegion", "postalCode") if addr_obj.get(k)]) or f"{city}, {state}".strip(", ")
                    out.append({
                        "name": name, "phone": phone, "address": addr,
                        "locality": str(addr_obj.get("addressLocality") or city), "city": city, "country": cc,
                        "website": website, "category": str(obj.get("@type") or ""), "matchedSubcategory": category, "source": "yellowpages_tls",
                    })
            except Exception:
                continue
        return out

    with ThreadPoolExecutor(max_workers=min(3, max_pages)) as pool:
        for batch in pool.map(fetch_page, range(1, max(1, min(4, int(max_pages))) + 1)):
            for item in batch:
                k = f"{item['name'].lower()}::{item['phone']}"
                if k not in seen:
                    seen.add(k)
                    leads.append(item)
    return leads
