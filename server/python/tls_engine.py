"""
server/python/tls_engine.py
Zero-Browser TLS & JA3 Impersonation Sidecar Service
Powered by primp (Rust) and curl_cffi (C) with Scrapling & Botasaurus.
Exposes high-speed HTTP API on http://127.0.0.1:5003 for Node.js backend.
"""

import sys
import os
os.environ.setdefault('RUST_LOG', 'off')
import json
import re
import base64
import threading
import socket
import ipaddress
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

try:
    import primp
except ImportError:
    primp = None

try:
    from curl_cffi import requests as curl_requests
except ImportError:
    curl_requests = None

try:
    from bs4 import BeautifulSoup
except ImportError:
    BeautifulSoup = None

from gmap_rpc import (
    scrape_gmap_paginated,
    lookup_gmap_place,
    scrape_justdial_web_tls,
    scrape_yellowpages_paginated,
)
from directories import dispatch_directory_scrape
from distiller import query_journal_duckdb, score_relevance_remote


class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128

    def handle_error(self, request, client_address):
        exc_type, exc_val, exc_tb = sys.exc_info()
        if exc_type in (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            return
        if isinstance(exc_val, OSError) and getattr(exc_val, 'winerror', None) in (10053, 10054):
            return
        super().handle_error(request, client_address)


_HTTP_LOCAL = threading.local()


_AGGREGATOR_HOSTS_RE = re.compile(
    r'(?:^|\.)(?:zomato\.com|zoma\.to|zomato\.onelink\.me|swiggy\.com|swiggy\.in|magicpin\.in|magicpin\.com|eazydiner\.com|dineout\.co\.in|thrivenow\.in|dotpe\.in|uengage\.in|orderhere\.io|justdial\.com|indiamart\.com|sulekha\.com|linktr\.ee|facebook\.com|instagram\.com|linkedin\.com|youtube\.com|twitter\.com|x\.com|google\.com|wa\.me|bit\.ly|tinyurl\.com|goo\.gl)$',
    re.I
)
_AGGREGATOR_EMAIL_DOMAINS = (
    '@zomato.', '@zoma.to', '@swiggy.', '@magicpin.', '@eazydiner.',
    '@dineout.', '@justdial.', '@sulekha.', '@linktr.ee', '@google.com', '@mysite.com'
)
_AGGREGATOR_SOCIAL_HANDLES = {
    'zomato', 'zomatoin', 'swiggy', 'swiggyindia', 'swiggy.in',
    'mymagicpin', 'mymagicpindelhi', 'magicpin.official', 'magicpin',
    'justdial', 'sulekha', 'eazydiner', 'dineout', 'dineout_india',
    '10072367', 'uc2k3ynsz9imcrtaskugcxew'
}


def _is_shared_or_aggregator_url(raw):
    try:
        u = str(raw or '').strip()
        if not u:
            return False
        parsed = urllib.parse.urlparse(u if '://' in u else f'https://{u}')
        host = (parsed.hostname or '').lower().lstrip('www.')
        return bool(host and _AGGREGATOR_HOSTS_RE.search(host))
    except Exception:
        return False


def _is_public_http_url(raw):
    """SSRF guard: only http(s) URLs whose DNS answers are global addresses."""
    try:
        value = str(raw or '').strip()
        if not value:
            return False
        parsed = urllib.parse.urlparse(value if '://' in value else f'https://{value}')
        if parsed.scheme not in ('http', 'https') or not parsed.hostname:
            return False
        host = parsed.hostname.strip().lower()
        if host in ('localhost', 'metadata.google.internal') or host.endswith('.local') or host.endswith('.internal'):
            return False
        for info in socket.getaddrinfo(host, None):
            ip = ipaddress.ip_address(info[4][0])
            if not ip.is_global or ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                return False
        return True
    except Exception:
        return False


def _get_curl_session(impersonate="chrome"):
    if curl_requests is None:
        return None
    cache = getattr(_HTTP_LOCAL, "curl_sessions", None)
    if cache is None:
        cache = {}
        _HTTP_LOCAL.curl_sessions = cache
    sess = cache.get(impersonate)
    if sess is None:
        sess = curl_requests.Session(impersonate=impersonate)
        cache[impersonate] = sess
    return sess


def _get_primp_client(impersonate="chrome", impersonate_os="windows"):
    if primp is None:
        return None
    key = f"{impersonate}:{impersonate_os}"
    cache = getattr(_HTTP_LOCAL, "primp_clients", None)
    if cache is None:
        cache = {}
        _HTTP_LOCAL.primp_clients = cache
    client = cache.get(key)
    if client is None:
        client = primp.Client(impersonate=impersonate, impersonate_os=impersonate_os)
        cache[key] = client
    return client


def _tls_fetch_text(url, impersonate="chrome", impersonate_os="windows", timeout=5):
    if not _is_public_http_url(url):
        return 0, ""
    is_justdial = "justdial.com" in url.lower()
    for attempt in range(2):
        imp = "chrome124" if attempt > 0 else impersonate
        try:
            if curl_requests is not None:
                sess = _get_curl_session(imp)
                r = sess.get(url, timeout=timeout)
                if r.status_code == 200 and not (is_justdial and len(r.text or "") < 500):
                    return r.status_code, r.text
            if primp is not None:
                c = _get_primp_client(imp, impersonate_os)
                r = c.get(url, timeout=timeout)
                if r.status_code == 200 and not (is_justdial and len(r.text or "") < 500):
                    return r.status_code, r.text
        except Exception:
            pass
    return 0, ""


def unwrap_bing_urls(html):
    """Decodes Bing ck/a base64 and Yahoo RU percent-encoded redirect URLs inline."""
    if not html:
        return ""
    out = html
    if "bing.com/ck/a" in out:
        def _repl(m):
            raw = m.group(0).replace("&amp;", "&")
            try:
                u = urllib.parse.parse_qs(urllib.parse.urlparse(raw).query).get("u", [""])[0]
                if u.startswith("a1"):
                    b64 = u[2:].replace("-", "+").replace("_", "/")
                    b64 += "=" * (-len(b64) % 4)
                    decoded = base64.b64decode(b64).decode("utf-8", "ignore")
                    if decoded.startswith("http"):
                        return decoded
            except Exception:
                pass
            return raw

        out = re.sub(r'https?://(?:www\.)?bing\.com/ck/a\?[^"\'\s<>]+', _repl, out, flags=re.I)

    if "/RU=" in out:
        def _yrepl(m):
            try:
                decoded = urllib.parse.unquote(m.group(1))
                if decoded.startswith("http"):
                    return decoded
            except Exception:
                pass
            return m.group(0)

        out = re.sub(r'https?://r\.search\.yahoo\.com/[^"\'\s<>]*?/RU=([^/"\'\s<>]+)/[^"\'\s<>]*', _yrepl, out, flags=re.I)
    return out


def extract_contacts_from_html(html, base_url=""):
    """Extracts emails, phone numbers, WhatsApp links, and social URLs from HTML."""
    if not html:
        return {"emails": [], "phones": [], "whatsapp": "", "socials": {}}

    # Emails regex (strictly alphabetic TLD 2-15 chars, blocks react@18.2.0 / js-cookie@2.2.1 / wix-fonts@1.14.0)
    email_re = r'[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,15}\b'
    raw_emails = set(re.findall(email_re, html))
    _npm_bad = ('react@', 'react-dom@', 'wix-fonts@', 'js-cookie@', 'polyfill@', 'gumlet', 'lodash@', 'jquery@', 'webpack@')
    valid_emails = [
        e for e in raw_emails
        if not any(b in e.lower() for b in ['example.com', 'wixpress', 'sentry', 'domain.com', 'john@email.com', 'robert@broofa.com', '@broofa.com', '@email.com', '@crazygames.com', '@test.com', '@yourdomain', '.png', '.jpg', '.webp', '.js', '.css', *_npm_bad, *_AGGREGATOR_EMAIL_DOMAINS])
        and not e.split('@', 1)[1].split('.', 1)[0].isdigit()
        and not e.lower().startswith('z00000')
        and len(e) <= 60
    ]

    # WhatsApp link regex
    wa_match = re.search(r'https?://(?:api\.whatsapp\.com/send\?phone=|wa\.me/)([0-9+]+)', html, re.I)
    whatsapp_link = f"https://wa.me/{wa_match.group(1).replace('+', '')}" if wa_match else ""

    # Social links
    socials = {}
    ig_bad = {'p', 'reel', 'reels', 'stories', 'explore', 'about', 'legal', 'accounts', 'o1'} | _AGGREGATOR_SOCIAL_HANDLES
    for ig_m in re.finditer(r'https?://(?:www\.)?instagram\.com/([a-zA-Z0-9_.-]+)', html, re.I):
        h = ig_m.group(1).strip()
        if len(h) >= 3 and h.lower() not in ig_bad:
            socials['instagram'] = f"https://instagram.com/{h}"
            break

    fb_bad = {'2008', 'people', 'p', 'sharer', 'sharer.php', 'share', 'share.php', 'wordpresscom', 'groups', 'events', 'help', 'pages', 'tr', 'plugins', 'dialog', 'privacy', 'policies', 'login', 'recover', 'watch', 'pg'} | _AGGREGATOR_SOCIAL_HANDLES
    for fb_m in re.finditer(r'https?://(?:www\.|m\.)?(?:facebook|fb)\.com/([a-zA-Z0-9_.-]+)', html, re.I):
        h = fb_m.group(1).strip()
        if len(h) >= 3 and h.lower() not in fb_bad:
            socials['facebook'] = f"https://facebook.com/{h}"
            break

    li_m = re.search(r'https?://(?:www\.)?linkedin\.com/((?:company|in)/[a-zA-Z0-9_.-]{3,})', html, re.I)
    if li_m and li_m.group(1).split('/', 1)[-1].lower() not in _AGGREGATOR_SOCIAL_HANDLES:
        socials['linkedin'] = f"https://linkedin.com/{li_m.group(1)}"

    yt_m = re.search(r'https?://(?:www\.)?youtube\.com/(?:@|channel/|c/)([a-zA-Z0-9_.-]{3,})', html, re.I)
    if yt_m:
        yh = yt_m.group(1).strip()
        if yh.lower() not in _AGGREGATOR_SOCIAL_HANDLES:
            socials['youtube'] = f"https://youtube.com/channel/{yh}" if re.match(r'^UC[a-zA-Z0-9_-]{20,}$', yh) else f"https://youtube.com/@{yh}"

    tw_m = re.search(r'https?://(?:www\.)?(?:twitter|x)\.com/([a-zA-Z0-9_]{3,})', html, re.I)
    if tw_m and tw_m.group(1).lower() not in ['intent', 'share', 'home']:
        socials['twitter'] = f"https://x.com/{tw_m.group(1)}"

    # Strip script/style/svg blocks before scanning phone digits so DOM/JS IDs never leak
    clean_html_for_phones = re.sub(
        r'<(script|style|noscript|svg)\b[^>]*>[\s\S]*?</\1>',
        ' ',
        html,
        flags=re.I
    )

    # Phone numbers (captures spaced/hyphenated/0-prefixed Indian mobiles & valid STD 01x..05x/07x/08x + [2-6] subscriber)
    raw_matches = re.findall(
        r'(?:(?:\+|0{0,2})91|0)?[\s.-]*(?:[6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}|[6-9]\d{9})\b|\b0(?:1[1-9]|2\d|3\d|4\d|5\d|7[1-9]|8\d)\d{0,2}[\s.-]?[2-6]\d{5,7}\b|\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b',
        clean_html_for_phones
    )
    raw_phones = []
    for m in raw_matches:
        s = m.strip()
        if not s:
            continue
        d = re.sub(r'\D', '', s)
        if not d or len(d) < 7 or d.endswith('7384397') or '00000' in d:
            continue
        if s not in raw_phones:
            raw_phones.append(s)
    raw_phones = raw_phones[:8]

    return {
        "emails": valid_emails[:5],
        "phones": raw_phones[:5],
        "whatsapp": whatsapp_link,
        "socials": socials
    }


BLACKLISTED_PHONES = {
    '7326059369', '6393138454', '9938012595', '9967462575',
    '8124222266', '8888888888', '9999999999', '1141444444',
    '9925252525', '1800200000', '1800102030'
}


def enrich_lead_dossier(name, locality, city, country="IN", website=""):
    """Online deep dossier hunter via TLS Chrome impersonation: Maps, Socials, Mobiles."""
    result = {
        "name": name,
        "city": city,
        "country": country,
        "mobilePhone": "",
        "landlinePhone": "",
        "whatsappLink": "",
        "email": "",
        "emails": [],
        "instagram": "",
        "instagramFollowers": "",
        "facebook": "",
        "facebookFollowers": "",
        "linkedin": "",
        "youtube": "",
        "twitter": "",
        "mapsLink": "",
        "rating": None,
        "reviewsCount": None,
        "address": ""
    }

    # 1. Crawl website if present (strictly skip aggregator/directory/social links)
    if website and not _is_shared_or_aggregator_url(website):
        try:
            target_url = website if website.startswith('http') else f"https://{website}"
            _, html = _tls_fetch_text(target_url, timeout=4)
            if html:
                contacts = extract_contacts_from_html(html, target_url)
                if contacts.get("emails"):
                    result["emails"] = contacts["emails"]
                    result["email"] = contacts["emails"][0]
                if contacts.get("whatsapp"):
                    result["whatsappLink"] = contacts["whatsapp"]
                socs = contacts.get("socials", {})
                for k in ["instagram", "facebook", "linkedin", "youtube", "twitter"]:
                    if socs.get(k):
                        result[k] = socs[k]
        except Exception:
            pass

    # 2. Search Online Dossier in parallel (Yahoo SERP first with /RU= unwrapping, Bing TLS only if clean)
    queries = [
        f'"{name}" "{city}" phone OR mobile OR contact OR email',
        f'"{name}" "{city}" (site:instagram.com OR site:facebook.com OR site:linkedin.com)'
    ]

    def _run_search(q):
        y_url = f"https://search.yahoo.com/search?p={urllib.parse.quote(q)}"
        _, y_raw = _tls_fetch_text(y_url, timeout=4.5)
        y_unwrapped = unwrap_bing_urls(y_raw)
        if y_unwrapped and ("compTitle" in y_unwrapped or 'class="dd algo' in y_unwrapped or "instagram.com/" in y_unwrapped or "facebook.com/" in y_unwrapped):
            return y_unwrapped
        b_url = f"https://www.bing.com/search?adlt=strict&q={urllib.parse.quote(q)}"
        _, b_raw = _tls_fetch_text(b_url, timeout=4.5)
        b_unwrapped = unwrap_bing_urls(b_raw)
        if b_unwrapped and "lowyat.net" not in b_unwrapped and "answers.microsoft.com" not in b_unwrapped:
            return b_unwrapped
        return y_unwrapped or ""

    with ThreadPoolExecutor(max_workers=2) as pool:
        html_pages = list(pool.map(_run_search, queries))

    for html in html_pages:
        try:
            if not html:
                continue

            # Social links in search results (reuse shared strict extractor)
            d_soc = extract_contacts_from_html(html).get("socials", {})
            for sk in ("instagram", "facebook", "linkedin", "youtube", "twitter"):
                if not result[sk] and d_soc.get(sk):
                    result[sk] = d_soc[sk]

            # Google Maps link in search results
            if not result["mapsLink"]:
                gm = re.search(r'https?://(?:maps\.google\.com|www\.google\.com/maps|maps\.app\.goo\.gl)/[^\s"\'<>]+', html, re.I)
                if gm:
                    result["mapsLink"] = gm.group(0)

            # Clean text for phone extraction
            clean_text = html
            if BeautifulSoup:
                soup = BeautifulSoup(html, 'html.parser')
                for s in soup(['script', 'style', 'noscript', 'head', 'header', 'footer']):
                    s.decompose()
                clean_text = soup.get_text(separator=' ')
            else:
                clean_text = re.sub(r'<[^>]+>', ' ', html)

            # Extract Mobiles & International Phones (strictly validated; never capture arbitrary numeric noise)
            if not result["mobilePhone"] and country == "IN":
                mobs = re.findall(r'(?:(?:\+|00)?91|0)?[\s.-]*([6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}|[6-9]\d{9})\b', clean_text)
                for m in mobs:
                    d10 = re.sub(r'\D', '', m)[-10:]
                    if len(d10) == 10 and d10 not in BLACKLISTED_PHONES and not d10.endswith('7384397') and '00000' not in d10:
                        result["mobilePhone"] = f"+91{d10}"
                        if not result["whatsappLink"]:
                            result["whatsappLink"] = f"https://wa.me/91{d10}"
                        break
            elif not result["mobilePhone"] and country != "IN":
                country_prefix_map = {
                    "GB": r'(?:\+44\s*7\d{3}|\b0?7\d{3})[\s.-]?\d{3}[\s.-]?\d{3}\b',
                    "US": r'(?:\+1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]?\d{4}\b',
                    "AU": r'(?:\+61\s*4|\b04)\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b',
                    "AE": r'(?:\+971\s*5|\b05)[024568][\s.-]?\d{3}[\s.-]?\d{4}\b',
                }
                tel_hits = re.findall(r'tel:([^"\'\s<>]+)', html, re.I)
                wa_hits = re.findall(r'(?:wa\.me|api\.whatsapp\.com/send\?phone=)/?(\d{8,15})', html, re.I)
                pat = country_prefix_map.get(country)
                cands = [*wa_hits, *tel_hits]
                if pat:
                    cands.extend(re.findall(pat, clean_text))
                for cand in cands:
                    s = str(cand).strip()
                    digits = re.sub(r'\D', '', s)
                    if len(digits) < 8 or (country != 'IN' and len(digits) == 12 and digits.startswith('91')):
                        continue
                    if s and not re.match(r'^(\d)\1{6,}$', digits):
                        result["mobilePhone"] = s
                        break

            # Extract Landlines (never hijack 06/07/08/09 11-digit mobiles or T9 7384397 noise)
            if not result["landlinePhone"] and country == "IN":
                std = re.search(r'\b(0(?:1[1-9]|2\d|3\d|4\d|5\d)\d{0,2}[-\s]?[2-6]\d{5,7})\b', clean_text)
                if std:
                    std_val = std.group(1).strip()
                    std_digits = re.sub(r'\D', '', std_val)
                    if not std_digits.endswith('7384397') and '00000' not in std_digits:
                        result["landlinePhone"] = std_val

            # Extract Email
            if not result["email"]:
                em = re.search(r'[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+', clean_text)
                if em and not any(b in em.group(0).lower() for b in ['bing.com', 'microsoft.com', 'example.com', 'john@email.com', 'robert@broofa.com', '@broofa.com', '@email.com', '@crazygames.com', '@test.com', '.png', *_AGGREGATOR_EMAIL_DOMAINS]):
                    result["email"] = em.group(0)
                    result["emails"].append(em.group(0))

        except Exception:
            continue

    # 3. DuckDuckGo Zero-Browser TLS Search for authentic Socials & official website domain
    if not (result["facebook"] and result["instagram"]):
        ddg_queries = [
            f"{name} {city} facebook",
            f"{name} {city} instagram"
        ]

        def _run_ddg(q):
            url = f"https://html.duckduckgo.com/html/?q={urllib.parse.quote_plus(q)}"
            st, raw = _tls_fetch_text(url, timeout=4.5)
            if st != 200 or not raw:
                return []
            hits = []
            for u in re.findall(r'href=["\']//duckduckgo\.com/l/\?uddg=([^"\'&]+)', raw):
                try:
                    dec = urllib.parse.unquote(u)
                    if dec.startswith('http'):
                        hits.append(dec)
                except Exception:
                    pass
            return hits

        ddg_hits = []
        with ThreadPoolExecutor(max_workers=2) as pool:
            for res_list in pool.map(_run_ddg, ddg_queries):
                ddg_hits.extend(res_list)

        fb_bad = {'2008', 'people', 'p', 'sharer', 'sharer.php', 'share', 'share.php', 'groups', 'events', 'help', 'pages', 'tr', 'plugins', 'dialog', 'privacy', 'policies', 'login', 'recover', 'watch'}
        ig_bad = {'p', 'reel', 'reels', 'stories', 'explore', 'about', 'legal', 'accounts', 'o1'}

        import time
        crawl_deadline = time.monotonic() + 4.2
        crawled_sites = 0
        for u in ddg_hits:
            if not result["facebook"] and "facebook.com/" in u.lower():
                fb_m = re.search(r'https?://(?:www\.)?facebook\.com/([a-zA-Z0-9_.-]+)', u, re.I)
                if fb_m:
                    h = fb_m.group(1).strip()
                    if len(h) >= 3 and h.lower() not in fb_bad:
                        result["facebook"] = f"https://facebook.com/{h}"
            if not result["instagram"] and "instagram.com/" in u.lower():
                ig_m = re.search(r'https?://(?:www\.)?instagram\.com/([a-zA-Z0-9_.-]+)', u, re.I)
                if ig_m:
                    h = ig_m.group(1).strip()
                    if len(h) >= 3 and h.lower() not in ig_bad:
                        result["instagram"] = f"https://instagram.com/{h}"
            if not website and crawled_sites < 3 and time.monotonic() < crawl_deadline and not _is_shared_or_aggregator_url(u) and not any(bad in u.lower() for bad in ['facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'youtube.com', 'justdial.com', 'indiamart.com', 'yellowpages', 'wikipedia.org', 'tripadvisor', 'mapsofindia', 'practo.com']):
                try:
                    crawled_sites += 1
                    cand_domain = u.split('?')[0].rstrip('/')
                    _, cand_html = _tls_fetch_text(cand_domain, timeout=2.5)
                    if cand_html:
                        cand_contacts = extract_contacts_from_html(cand_html, cand_domain)
                        for k in ["instagram", "facebook", "linkedin", "youtube", "twitter"]:
                            if not result[k] and cand_contacts.get("socials", {}).get(k):
                                result[k] = cand_contacts["socials"][k]
                        if not result["email"] and cand_contacts.get("emails"):
                            result["email"] = cand_contacts["emails"][0]
                            result["emails"].extend(cand_contacts["emails"])
                        if not result.get("website"):
                            result["website"] = cand_domain
                except Exception:
                    pass

    phones_found = [p for p in [result.get("mobilePhone"), result.get("landlinePhone")] if p]
    result["phones"] = list(dict.fromkeys(phones_found))
    return result


class TLSEngineHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def setup(self):
        super().setup()
        try:
            self.request.settimeout(25.0)
        except Exception:
            pass

    def log_message(self, format, *args):
        # Quiet standard HTTP logs
        return

    def _send_json(self, status_code, data):
        try:
            body = json.dumps(data).encode('utf-8')
            req_conn = str(self.headers.get('Connection') or '').lower()
            keep_alive = ('close' not in req_conn)
            self.close_connection = not keep_alive
            self.send_response(status_code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            if keep_alive:
                self.send_header('Connection', 'keep-alive')
                self.send_header('Keep-Alive', 'timeout=30, max=200')
            else:
                self.send_header('Connection', 'close')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(body)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError, OSError):
            self.close_connection = True

    def do_OPTIONS(self):
        self.close_connection = True
        self.send_response(200)
        self.send_header('Content-Length', '0')
        self.send_header('Connection', 'close')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        if self.path == '/health' or self.path == '/':
            self._send_json(200, {
                "status": "ok",
                "engine": "tls_sidecar",
                "primp_available": primp is not None,
                "curl_cffi_available": curl_requests is not None
            })
        else:
            self._send_json(404, {"error": "Not Found"})

    def do_POST(self):
        content_len = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_len).decode('utf-8') if content_len > 0 else '{}'
        try:
            payload = json.loads(body)
        except Exception:
            self._send_json(400, {"error": "Invalid JSON body"})
            return

        endpoint = self.path.rstrip('/')

        # 1. Generic TLS-Spoofed Fetch
        if endpoint == '/fetch':
            url = payload.get('url')
            if not url:
                self._send_json(400, {"error": "Missing 'url' parameter"})
                return

            impersonate = payload.get('impersonate', 'chrome')
            impersonate_os = payload.get('os', 'windows')
            timeout = payload.get('timeout', 15)
            do_unwrap = bool(payload.get('unwrap'))

            try:
                # curl_cffi first: primp receives DuckDuckGo's HTTP 202 challenge
                # (15 KB shell) where curl_cffi gets the full 200 result page.
                resp = None
                is_justdial_target = "justdial.com" in str(url).lower()
                for jd_attempt in range(2 if is_justdial_target else 1):
                    imp = "chrome124" if jd_attempt > 0 else impersonate
                    if curl_requests:
                        try:
                            sess = _get_curl_session(imp)
                            resp = sess.get(url, timeout=timeout)
                        except Exception:
                            resp = None
                    if (resp is None or resp.status_code >= 400 or (resp.status_code == 202 and len(resp.text or "") < 20000) or (is_justdial_target and len(resp.text or "") < 500)) and primp:
                        alt = _get_primp_client(imp, impersonate_os)
                        alt_resp = alt.get(url, timeout=timeout)
                        if resp is None or (alt_resp.status_code == 200 and len(alt_resp.text or "") > len(resp.text or "")):
                            resp = alt_resp
                    if resp is not None and (not is_justdial_target or len(resp.text or "") >= 500):
                        break
                if resp is None:
                    self._send_json(500, {"error": "Neither primp nor curl_cffi is available"})
                    return
                text = unwrap_bing_urls(resp.text) if do_unwrap else resp.text
                self._send_json(200, {
                    "status_code": resp.status_code,
                    "text": text,
                    "headers": dict(resp.headers)
                })
            except Exception as e:
                self._send_json(502, {"error": str(e)})

        # 2. In-Flight Website Contact Crawl (Homepage + up to 2 /contact or /about subpages)
        elif endpoint == '/crawl/website':
            url = payload.get('url')
            if not url:
                self._send_json(400, {"error": "Missing 'url' parameter"})
                return
            if _is_shared_or_aggregator_url(url):
                self._send_json(200, {"emails": [], "phones": [], "whatsapp": "", "socials": {}, "skipped": "aggregator"})
                return

            try:
                if not url.startswith('http'):
                    url = 'https://' + url
                base_url = url.rstrip('/')
                t_out = payload.get('timeout', 6)

                def _tls_get(target_u):
                    if not _is_public_http_url(target_u):
                        return ""
                    # Prefer pooled curl_cffi first to avoid Rust primp h2 close_notify EOF storms on websites.
                    if curl_requests:
                        try:
                            sess = _get_curl_session("chrome")
                            r = sess.get(target_u, timeout=t_out)
                            if r.status_code < 400 and r.text:
                                return r.text
                        except Exception:
                            pass
                    if primp:
                        try:
                            c = _get_primp_client("chrome", "windows")
                            return c.get(target_u, timeout=t_out).text
                        except Exception:
                            pass
                    return ""

                home_html = _tls_get(url)
                sub_urls = [f"{base_url}/contact", f"{base_url}/contact-us"]
                if home_html:
                    for m in re.findall(r'href=["\']([^"\']*(?:contact|reach|about)[^"\']*)["\']', home_html, re.I):
                        abs_u = urllib.parse.urljoin(base_url + '/', m).split('#')[0]
                        if abs_u.startswith(base_url) and abs_u not in sub_urls and not re.search(r'\.(pdf|jpg|png|css|js)$', abs_u, re.I):
                            sub_urls.append(abs_u)
                        if len(sub_urls) >= 3:
                            break

                combined_html = home_html or ""
                with ThreadPoolExecutor(max_workers=2) as pool:
                    for sub_html in pool.map(lambda u: _tls_get(u) if u else "", sub_urls[:2]):
                        if sub_html:
                            combined_html += "\n" + sub_html

                contacts = extract_contacts_from_html(combined_html, url)
                self._send_json(200, {
                    "url": url,
                    "contacts": contacts
                })
            except Exception as e:
                self._send_json(200, {
                    "url": url,
                    "contacts": {"emails": [], "phones": [], "whatsapp": "", "socials": {}},
                    "error": str(e)
                })

        # 3c. Batched Google Maps tbm=map Extractor (Parallel sidecar roundtrip per zone)
        elif endpoint == '/scrape/gmap-batch':
            queries = [str(q or '').strip() for q in (payload.get('queries') or []) if str(q or '').strip()]
            if not queries:
                self._send_json(400, {"error": "queries array is required", "leads": []})
                return
            lat = payload.get('lat')
            lng = payload.get('lng')
            country = payload.get('country', 'IN')
            max_pages = int(payload.get('maxPages', 4) or 4)
            sec_pages = int(payload.get('secondaryMaxPages', max_pages) or max_pages)
            radius_m = int(payload.get('radius', 12000) or 12000)

            def _run_gmap_item(idx_q):
                idx, q = idx_q
                pg = max_pages if idx <= 1 else min(max_pages, max(1, sec_pages))
                items = scrape_gmap_paginated(q, lat=lat, lng=lng, country=country, max_pages=pg, radius_m=radius_m)
                for it in items:
                    it["_queryIndex"] = idx
                return items

            try:
                all_leads = []
                seen = set()
                max_bw = max(4, min(16, int(os.environ.get('TLS_BATCH_WORKERS', '4') or 4)))
                workers = min(max_bw, len(queries))
                with ThreadPoolExecutor(max_workers=workers) as pool:
                    for batch in pool.map(_run_gmap_item, list(enumerate(queries))):
                        for item in batch or []:
                            k = item.get("placeId") or f"{item.get('name', '').lower()}::{(item.get('phone') or '')}"
                            if k not in seen:
                                seen.add(k)
                                all_leads.append(item)
                self._send_json(200, {"success": True, "count": len(all_leads), "leads": all_leads})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e), "leads": []})

        # 3. Direct Google Maps tbm=map Parallel Paginator (All 11 Countries)
        elif endpoint == '/scrape/gmap':
            query = str(payload.get('query', '')).strip()
            if not query:
                self._send_json(400, {"error": "query is required", "leads": []})
                return
            try:
                leads = scrape_gmap_paginated(
                    query,
                    lat=payload.get('lat'),
                    lng=payload.get('lng'),
                    country=payload.get('country', 'IN'),
                    max_pages=int(payload.get('maxPages', 5) or 5),
                    radius_m=int(payload.get('radius', 12000) or 12000),
                )
                self._send_json(200, {"success": True, "count": len(leads), "leads": leads})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e), "leads": []})

        # 3b. Direct Google Maps Single Place Lookup (Direction / Card Rescue)
        elif endpoint == '/lookup/gmap-place':
            name = str(payload.get('name', '')).strip()
            if not name:
                self._send_json(400, {"error": "name is required"})
                return
            try:
                place = lookup_gmap_place(
                    name,
                    locality=payload.get('locality', ''),
                    city=payload.get('city', ''),
                    lat=payload.get('lat'),
                    lng=payload.get('lng'),
                    country=payload.get('country', 'IN'),
                    place_id=payload.get('placeId', ''),
                )
                self._send_json(200, {"success": True, "place": place})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e)})

        # 4. Justdial High-Speed Directory Scrape (India, Paginated TLS __NEXT_DATA__)
        elif endpoint == '/scrape/justdial':
            category = payload.get('category', '').strip()
            city = payload.get('city', '').strip()
            ncatid = payload.get('ncatid') or None
            zone = str(payload.get('zone', '') or '').strip()
            if not category or not city:
                self._send_json(400, {"error": "category and city are required"})
                return
            try:
                leads = scrape_justdial_web_tls(
                    category,
                    city,
                    max_pages=int(payload.get('maxPages', 3) or 3),
                    ncatid=ncatid,
                    zone=zone
                )
                self._send_json(200, {"success": True, "count": len(leads), "leads": leads})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e), "leads": []})

        # 5. YellowPages High-Speed Directory Scrape (US, CA, Paginated)
        elif endpoint == '/scrape/yellowpages':
            category = payload.get('category', '').strip()
            city = payload.get('city', '').strip()
            state = payload.get('state', '').strip()
            country = payload.get('country', 'US').upper()
            try:
                leads = scrape_yellowpages_paginated(category, city, state, country, max_pages=int(payload.get('maxPages', 3) or 3))
                self._send_json(200, {"success": True, "count": len(leads), "leads": leads})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e), "leads": []})

        # 5. Real-Time Deep Lead Dossier Enricher (Maps, Mobiles, Socials)
        elif endpoint == '/enrich/lead':
            name = payload.get('name', '').strip()
            city = payload.get('city', '').strip()
            locality = payload.get('locality', '').strip()
            country = payload.get('country', 'IN').strip().upper()
            website = payload.get('website', '').strip()

            if not name:
                self._send_json(400, {"success": False, "error": "name is required"})
                return

            try:
                enriched = enrich_lead_dossier(name, locality, city, country, website)
                self._send_json(200, {"success": True, "lead": enriched})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e)})

        # 6b. Batched Country Directory Scrape (1 IPC roundtrip per zone for GB/AU/AE/US/IN)
        elif endpoint == '/scrape/directory-batch':
            jobs = payload.get('jobs') or []
            if not isinstance(jobs, list) or not jobs:
                self._send_json(400, {"error": "jobs array is required", "leads": []})
                return

            def _run_dir_job(job):
                if not isinstance(job, dict):
                    return []
                cc = str(job.get('country', 'GB')).strip().upper()
                cat = str(job.get('category', '')).strip()
                city = str(job.get('city', '')).strip()
                eng = str(job.get('engine', '')).strip()
                mp = int(job.get('maxPages', 2) or 2)
                if not cat or not city:
                    return []
                if eng == 'justdial':
                    return scrape_justdial_web_tls(cat, city, max_pages=mp, ncatid=job.get('ncatid'), zone=str(job.get('zone', '') or ''))
                return dispatch_directory_scrape(cc, cat, city, max_pages=mp, engine=eng)

            try:
                merged = []
                seen = set()
                max_bw = max(4, min(16, int(os.environ.get('TLS_BATCH_WORKERS', '4') or 4)))
                with ThreadPoolExecutor(max_workers=min(max_bw, len(jobs))) as pool:
                    for rows in pool.map(_run_dir_job, jobs[:10]):
                        for r in rows or []:
                            k = r.get('jdDocId') or f"{str(r.get('name', '')).lower()}::{r.get('phone', '')}"
                            if k not in seen:
                                seen.add(k)
                                merged.append(r)
                self._send_json(200, {"success": True, "count": len(merged), "leads": merged})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e), "leads": []})

        # 6. Country-Routed Structured Directory Scrapers (GB Yell, AU YP, AE YP-UAE, Bing Local)
        elif endpoint == '/scrape/directory':
            category = str(payload.get('category', '')).strip()
            city = str(payload.get('city', '')).strip()
            country = str(payload.get('country', 'GB')).strip().upper()
            engine = str(payload.get('engine', '')).strip()
            max_pages = int(payload.get('maxPages', 2) or 2)
            try:
                leads = dispatch_directory_scrape(country, category, city, max_pages=max_pages, engine=engine)
                self._send_json(200, {"success": True, "count": len(leads), "leads": leads})
            except Exception as e:
                self._send_json(500, {"success": False, "error": str(e), "leads": []})

        # 7. Read-Only DuckDB Distillation & SQL Export Filter
        elif endpoint == '/distill/query':
            journal_path = str(payload.get('journalPath', '')).strip()
            filters = payload.get('filters') or {}
            limit = int(payload.get('limit', 5000) or 5000)
            try:
                out = query_journal_duckdb(journal_path, filters=filters, limit=limit)
                self._send_json(200, out)
            except Exception as e:
                self._send_json(500, {"ok": False, "error": str(e), "leads": []})

        # 8. FastEmbed Relevance Proxy (routes to shared :5004 when configured, or lexical fallback)
        elif endpoint == '/score/relevance':
            subcat = str(payload.get('subcategory', '')).strip()
            texts = [str(t or '') for t in (payload.get('texts') or [])]
            scores = score_relevance_remote(subcat, texts)
            if scores is None:
                q_toks = set(subcat.lower().split())
                scores = [round(len(q_toks & set(t.lower().split())) / max(1, len(q_toks)), 4) for t in texts]
            self._send_json(200, {"ok": True, "scores": scores})

        else:
            self._send_json(404, {"error": f"Unknown endpoint: {endpoint}"})


def run_server(port=5003):
    host = os.environ.get('TLS_SIDECAR_HOST', '127.0.0.1').strip() or '127.0.0.1'
    server = ThreadedHTTPServer((host, port), TLSEngineHandler)
    print(f"[*] TLS Impersonation Sidecar Engine listening on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("[*] Stopping TLS engine...")
        server.server_close()


if __name__ == '__main__':
    port = 5003
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        port = int(sys.argv[1])
    run_server(port)
