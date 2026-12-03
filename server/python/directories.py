"""
server/python/directories.py
Native TLS + Selectolax Country-Routed Directory Scrapers for GB, AU, AE & Bing Local:
  - GB: Yell.com
  - AU: YellowPages.com.au
  - AE: YellowPages-UAE / Connect.ae
  - Global (IN/US/GB/AU/AE): Bing Local / Maps card extraction
"""

import json
import re
import urllib.parse

try:
    # selectolax >= 1.0 removed the old Modest backend and raises ImportError
    # from selectolax.parser; lexbor is the supported engine and the API matches.
    try:
        from selectolax.lexbor import LexborHTMLParser as HTMLParser
    except ImportError:
        from selectolax.parser import HTMLParser
except ImportError:
    HTMLParser = None

from gmap_rpc import _http_get


def _text(node):
    return node.text(strip=True) if node is not None else ""


def _safe_external_site(href, dir_host=""):
    u = str(href or "").strip()
    if not u.startswith(("http://", "https://")):
        return ""
    low = u.lower()
    if any(bad in low for bad in ("google.com/maps", "maps.google.", "goo.gl/maps", "facebook.com", "instagram.com", "youtube.com", "twitter.com", "x.com")):
        return ""
    if dir_host and dir_host in low:
        return ""
    return u


def _extract_jsonld_leads(tree, city, country, category, source, dir_host=""):
    leads = []
    if tree is None:
        return leads
    for node in tree.css('script[type="application/ld+json"]'):
        try:
            raw = node.text(strip=False) or ""
            data = json.loads(raw)
        except Exception:
            continue
        items = data if isinstance(data, list) else (data.get("itemListElement") or data.get("@graph") or [data])
        for entry in items:
            obj = entry.get("item", entry) if isinstance(entry, dict) else None
            if not isinstance(obj, dict):
                continue
            otype = str(obj.get("@type") or "").lower()
            if not otype or otype not in ("localbusiness", "organization", "store", "medicalclinic", "hospital", "dentist", "restaurant", "hotel", "autorepair", "professionalservice", "homeandconstructionbusiness", "plumber", "plumbing", "electrician", "place"):
                if not otype or ("business" not in otype and "store" not in otype and "service" not in otype):
                    continue
            name = str(obj.get("name") or "").strip()
            if not name or len(name) < 2:
                continue
            phone = str(obj.get("telephone") or "").strip()
            website = _safe_external_site(obj.get("sameAs") or obj.get("url") or "", dir_host)
            addr_obj = obj.get("address") if isinstance(obj.get("address"), dict) else {}
            addr = ", ".join([str(addr_obj.get(k) or "").strip() for k in ("streetAddress", "addressLocality", "addressRegion", "postalCode") if addr_obj.get(k)])
            geo = obj.get("geo") if isinstance(obj.get("geo"), dict) else {}
            lat = geo.get("latitude")
            lng = geo.get("longitude")
            leads.append({
                "name": name,
                "phone": phone,
                "website": website,
                "address": addr or city,
                "city": str(addr_obj.get("addressLocality") or city).split(",")[0].strip(),
                "country": country,
                "lat": float(lat) if lat is not None else None,
                "lng": float(lng) if lng is not None else None,
                "category": str(obj.get("@type") or ""),
                "matchedSubcategory": category,
                "source": source,
            })
    return leads


def _scrape_open_cards(url, category, location, country, source, dir_host, fallback_suffix):
    html = _http_get(url, timeout=8)
    if not html or HTMLParser is None:
        return []
    tree = HTMLParser(html)
    out = _extract_jsonld_leads(tree, location.split(",")[0].strip(), country, category, source, dir_host)
    for card in tree.css("article, .listing, .result, .company-card, .entry, .freeindex-listing"):
        name = _text(card.css_first("h2 a, h3 a, .company-name, .business-name, .listing-title, a[itemprop='name']"))
        if not name or len(name) < 2:
            continue
        tel = card.css_first('a[href^="tel:"]')
        phone = (tel.attributes.get("href", "")[4:] if tel else "") or _text(card.css_first(".phone, .tel, [itemprop='telephone']"))
        addr = _text(card.css_first(".address, [itemprop='address'], .street-address"))
        site = card.css_first('a[rel*="nofollow"][href^="http"], a[itemprop="url"][href^="http"], a.website[href^="http"]')
        website = _safe_external_site(site.attributes.get("href", "") if site else "", dir_host)
        out.append({
            "name": name, "phone": phone.strip(), "website": website,
            "address": addr or f"{location}, {fallback_suffix}", "city": location.split(",")[0].strip(),
            "country": country, "category": "", "matchedSubcategory": category, "source": source,
        })
    return out


def scrape_yell_uk(category, location, max_pages=2):
    """Scrapes Yell.com (GB) with resilient open UK directory failover (Cylex UK / FreeIndex) when Cloudflare blocks."""
    leads = []
    if not category or not location or HTMLParser is None:
        return leads
    seen = set()
    city_only = location.split(",")[0].strip()

    def push_unique(row):
        k = f"{row['name'].lower()}::{(row.get('phone') or '')}"
        if k in seen or not row.get("name"):
            return
        seen.add(k)
        leads.append(row)

    for page in range(1, max(1, min(3, int(max_pages))) + 1):
        url = f"https://www.yell.com/ucs/UcsSearchAction.do?keywords={urllib.parse.quote(category)}&location={urllib.parse.quote(location)}&pageNum={page}"
        html = _http_get(url, timeout=8)
        if not html:
            break
        tree = HTMLParser(html)
        for row in _extract_jsonld_leads(tree, city_only, "GB", category, "yell_directory", "yell.com"):
            push_unique(row)
        for card in tree.css("article.businessCapsule"):
            name = _text(card.css_first(".businessCapsule--name"))
            if not name:
                continue
            phone_el = card.css_first(".business--telephoneNumber") or card.css_first('a[href^="tel:"]')
            phone = (_text(phone_el) or (phone_el.attributes.get("href", "") if phone_el else "")).replace("tel:", "").strip()
            addr = _text(card.css_first(".businessCapsule--address"))
            site_el = card.css_first('a[data-tracking="WL:WEBSITE"]') or card.css_first("a.businessCapsule--ctaItem[href^='http']")
            website = _safe_external_site(site_el.attributes.get("href", "") if site_el else "", "yell.com")
            cat = _text(card.css_first(".businessCapsule--classification"))
            push_unique({
                "name": name, "phone": phone, "website": website,
                "address": addr or f"{location}, UK", "city": city_only,
                "country": "GB", "category": cat, "matchedSubcategory": category,
                "source": "yell_directory",
            })

    if len(leads) < 3:
        for fallback_url, dir_host in (
            (f"https://www.cylex-uk.co.uk/s?q={urllib.parse.quote(category)}&c={urllib.parse.quote(city_only)}", "cylex-uk.co.uk"),
            (f"https://www.freeindex.co.uk/searchresults.htm?k={urllib.parse.quote(category)}&l={urllib.parse.quote(city_only)}", "freeindex.co.uk"),
        ):
            for row in _scrape_open_cards(fallback_url, category, location, "GB", "uk_directory", dir_host, "UK"):
                push_unique(row)
    return leads


_AU_CITY_STATE_SLUG = {
    "sydney": "sydney-nsw", "melbourne": "melbourne-vic", "brisbane": "brisbane-qld",
    "perth": "perth-wa", "adelaide": "adelaide-sa", "gold coast": "gold-coast-qld",
    "canberra": "canberra-act", "hobart": "hobart-tas", "darwin": "darwin-nt",
    "newcastle": "newcastle-nsw", "wollongong": "wollongong-nsw", "geelong": "geelong-vic",
}


def scrape_yp_au(category, location, max_pages=2):
    """Scrapes YellowPages.com.au (AU) via /find/<cat>/<city> SEO route + JSON-LD LocalBusiness + DOM cards."""
    leads = []
    if not category or not location or HTMLParser is None:
        return leads
    seen = set()
    city_only = location.split(",")[0].strip()
    city_low = city_only.lower()
    slug_loc = _AU_CITY_STATE_SLUG.get(city_low) or re.sub(r"[^a-z0-9]+", "-", city_low).strip("-")
    slug_cat = re.sub(r"[^a-z0-9]+", "-", category.lower().strip()).strip("-")
    cat_slugs = [slug_cat] if slug_cat.endswith("s") else [f"{slug_cat}s", slug_cat]

    def push_unique(row):
        name_low = str(row.get("name") or "").strip().lower()
        if not name_low or name_low in ("home", "nsw", "vic", "qld", "wa", "sa", "tas", "act", "nt", city_low):
            return
        k = f"{name_low}::{(row.get('phone') or '')}"
        if k in seen:
            return
        seen.add(k)
        leads.append(row)

    for page in range(1, max(1, min(3, int(max_pages))) + 1):
        html = ""
        for cs in cat_slugs:
            find_url = f"https://www.yellowpages.com.au/find/{cs}/{slug_loc}" + (f"/page-{page}" if page > 1 else "")
            html = _http_get(find_url, timeout=8)
            if html and "LocalBusiness" in html:
                break
            html = ""
        if not html:
            url = f"https://www.yellowpages.com.au/search/listings?clue={urllib.parse.quote(category)}&locationClue={urllib.parse.quote(location)}&pageNumber={page}"
            html = _http_get(url, timeout=8)
        if not html or "Data Preparation & Processing" in html:
            break
        tree = HTMLParser(html)
        for row in _extract_jsonld_leads(tree, city_only, "AU", category, "yp_au_directory", "yellowpages.com.au"):
            push_unique(row)
        for card in tree.css("[data-testid*='listing'], .search-result, .listing-data"):
            name = _text(card.css_first(".listing-name, h2, h3, a.listing-name"))
            if not name or len(name) < 2:
                continue
            tel_el = card.css_first('a[href^="tel:"]')
            phone = (tel_el.attributes.get("href", "") if tel_el else "").replace("tel:", "").strip()
            addr = _text(card.css_first(".listing-address, .mappable-address"))
            site_el = card.css_first("a.contact-url, a[data-click-event='website']")
            website = _safe_external_site(site_el.attributes.get("href", "") if site_el else "", "yellowpages.com.au")
            cat_el = card.css_first(".listing-heading, .category, .categories")
            raw_cat = _text(cat_el)
            push_unique({
                "name": name, "phone": phone, "website": website,
                "address": addr or f"{location}, Australia", "city": city_only,
                "country": "AU", "category": raw_cat, "matchedSubcategory": category,
                "source": "yp_au_directory",
            })
    return leads


def scrape_yp_ae(category, location, max_pages=2):
    """Scrapes YellowPages-UAE & Connect.ae structured listings (filtering out map redirects)."""
    leads = []
    if not category or not location or HTMLParser is None:
        return leads
    seen = set()
    slug_cat = re.sub(r"[^a-z0-9]+", "-", category.lower()).strip("-")
    slug_loc = re.sub(r"[^a-z0-9]+", "-", location.split(",")[0].lower()).strip("-")
    city_only = location.split(",")[0].strip()
    for page in range(1, max(1, min(3, int(max_pages))) + 1):
        url = f"https://www.yellowpages-uae.com/uae/{slug_loc}/{slug_cat}?page={page}"
        html = _http_get(url, timeout=8)
        if not html:
            break
        tree = HTMLParser(html)
        for row in _extract_jsonld_leads(tree, city_only, "AE", category, "uae_directory", "yellowpages-uae.com"):
            k = f"{row['name'].lower()}::{(row.get('phone') or '')}"
            if k not in seen:
                seen.add(k)
                leads.append(row)
        for card in tree.css("article, .listing, .search-item, .box"):
            name = _text(card.css_first("h2 a, .title a, h3 a, .company-name, .card-title, h3"))
            if not name or len(name) < 2:
                raw = _text(card)
                name = re.split(r"Established\s*:|Location\s*:|More Info|Products\s*&", raw, maxsplit=1)[0].strip()
            if not name or len(name) < 2 or len(name) > 95:
                continue
            tel_el = card.css_first('a[href^="tel:"]')
            phone = (tel_el.attributes.get("href", "") if tel_el else "").replace("tel:", "").strip()
            addr = _text(card.css_first(".address, .location"))
            website = ""
            for a in card.css('a[href^="http"]'):
                cand_site = _safe_external_site(a.attributes.get("href", ""), "yellowpages-uae")
                if cand_site:
                    website = cand_site
                    break
            cat_el = card.css_first(".category, .categories, .business-category")
            raw_cat = _text(cat_el)
            k = f"{name.lower()}::{phone}"
            if k in seen:
                continue
            seen.add(k)
            leads.append({
                "name": name, "phone": phone, "website": website,
                "address": addr or f"{location}, UAE", "city": city_only,
                "country": "AE", "category": raw_cat, "matchedSubcategory": category,
                "source": "uae_directory",
            })
    return leads


def scrape_bing_local(category, location, country="US"):
    """Extracts structured Bing Local / Maps pack cards without loose Web SERP blog noise."""
    leads = []
    if not category or not location:
        return leads
    cc = str(country or "US").upper()
    q = f"{category} in {location}"
    for url in (
        f"https://www.bing.com/local?q={urllib.parse.quote(q)}",
        f"https://www.bing.com/maps/default.aspx?q={urllib.parse.quote(q)}",
    ):
        html = _http_get(url, timeout=7)
        if not html:
            continue
        for m in re.finditer(r'"title"\s*:\s*"([^"]{3,90})"[^}]{0,300}?"latitude"\s*:\s*([-\d.]+)[^}]*?"longitude"\s*:\s*([-\d.]+)', html):
            name = m.group(1).strip()
            lat = float(m.group(2))
            lng = float(m.group(3))
            chunk = html[max(0, m.start() - 350):m.end() + 600]
            ph_m = re.search(r'"phone"\s*:\s*"([^"]{6,24})"', chunk)
            ws_m = re.search(r'"website"\s*:\s*"(https?://[^"]+)"', chunk)
            ad_m = re.search(r'"addressLine"\s*:\s*"([^"]{3,120})"', chunk)
            cat_m = re.search(r'"(?:primaryCategoryName|entityCategory|category)"\s*:\s*"([^"]{2,60})"', chunk)
            leads.append({
                "name": name, "lat": lat, "lng": lng,
                "phone": ph_m.group(1) if ph_m else "",
                "website": _safe_external_site(ws_m.group(1) if ws_m else ""),
                "address": ad_m.group(1) if ad_m else location,
                "city": location.split(",")[0].strip(), "country": cc,
                "category": cat_m.group(1).strip() if cat_m else "",
                "matchedSubcategory": category, "source": "bing_local",
            })
        if HTMLParser is not None:
            tree = HTMLParser(html)
            for card in tree.css(".b_entityTP, .lc_content, [data-entity]"):
                name = _text(card.css_first("h2, .b_entityTitle, .lc_title, a"))
                if not name or len(name) < 2:
                    continue
                tel = card.css_first('a[href^="tel:"]')
                phone = (tel.attributes.get("href", "")[4:] if tel else "") or ""
                addr = _text(card.css_first(".b_address, .lc_addr")) or location
                leads.append({
                    "name": name, "phone": phone.strip(), "website": "",
                    "address": addr, "city": location.split(",")[0].strip(),
                    "country": cc, "category": "", "matchedSubcategory": category, "source": "bing_local",
                })
        if leads:
            break
    return leads


def scrape_intl_directory(country, category, location):
    """Covers DE, FR, IE, NZ, SG open directories via JSON-LD + card selectors."""
    cc = str(country or "").upper()
    city_only = location.split(",")[0].strip()
    slug_cat = re.sub(r"[^a-z0-9]+", "-", category.lower()).strip("-")
    slug_city = re.sub(r"[^a-z0-9]+", "-", city_only.lower()).strip("-")
    targets = {
        "DE": (f"https://www.11880.com/suche/{urllib.parse.quote(slug_cat)}/{urllib.parse.quote(slug_city)}", "11880.com", "de_directory", "Germany"),
        "FR": (f"https://www.cylex-locale.fr/s?q={urllib.parse.quote(category)}&c={urllib.parse.quote(city_only)}", "cylex-locale.fr", "fr_directory", "France"),
        "IE": (f"https://www.goldenpages.ie/q/business/advanced/where/{urllib.parse.quote(city_only)}/what/{urllib.parse.quote(category)}/", "goldenpages.ie", "ie_directory", "Ireland"),
        "NZ": (f"https://yellow.co.nz/{urllib.parse.quote(slug_city)}/{urllib.parse.quote(slug_cat)}", "yellow.co.nz", "nz_directory", "New Zealand"),
        "SG": (f"https://www.yellowpages.com.sg/search/all/{urllib.parse.quote(slug_cat)}", "yellowpages.com.sg", "sg_directory", "Singapore"),
    }
    spec = targets.get(cc)
    if not spec:
        return []
    url, host, source, suffix = spec
    return _scrape_open_cards(url, category, location, cc, source, host, suffix)


def dispatch_directory_scrape(country, category, location, max_pages=2, engine=""):
    cc = str(country or "GB").upper()
    eng = str(engine or "").lower()
    if eng == "bing_local" or cc == "BING_LOCAL":
        safe_cc = cc if cc != "BING_LOCAL" else "GB"
        return scrape_bing_local(category, location, safe_cc)
    if cc == "GB":
        return scrape_yell_uk(category, location, max_pages)
    if cc == "AU":
        return scrape_yp_au(category, location, max_pages)
    if cc == "AE":
        return scrape_yp_ae(category, location, max_pages)
    if cc in ("DE", "FR", "IE", "NZ", "SG"):
        return scrape_intl_directory(cc, category, location)
    return []
