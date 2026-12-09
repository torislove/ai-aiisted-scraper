"""
windows-cluster/email_enricher.py
Gentle Work-Safe Website-to-Email, WhatsApp & Social Enricher.
Scans verified leads that already have official websites using lightweight HTTP (zero headless browser RAM)
to extract corporate emails, secondary phones, Instagram, Facebook, LinkedIn, and YouTube links.
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Dict, List
from urllib.parse import urljoin

import httpx

from db import ClusterDB
from lead_cleaner import clean_email, clean_lead_record


EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,12}")
SOCIAL_PATTERNS = {
    "instagram": re.compile(r"https?://(?:www\.)?instagram\.com/[a-zA-Z0-9._\-]{2,60}/?", re.I),
    "facebook": re.compile(r"https?://(?:www\.)?facebook\.com/(?!sharer)[a-zA-Z0-9.\-_]{2,80}/?", re.I),
    "linkedin": re.compile(r"https?://(?:www\.)?linkedin\.com/(?:company|in)/[a-zA-Z0-9.\-_]{2,80}/?", re.I),
    "youtube": re.compile(r"https?://(?:www\.)?youtube\.com/(?:@|channel/|c/)[a-zA-Z0-9.\-_]{2,80}/?", re.I),
    "whatsappLink": re.compile(r"https?://(?:wa\.me|api\.whatsapp\.com/send\?phone=)[0-9]{10,15}", re.I),
}


def _crawl_single_site(lead: Dict[str, Any]) -> Dict[str, Any]:
    url = str(lead.get("website") or "").strip()
    if not url or not url.startswith(("http://", "https://")):
        return {"id": lead["id"], "found": False}

    emails: List[str] = []
    socials: Dict[str, str] = {}
    headers = {"User-Agent": "Mozilla/5.0 (compatible; ScraperAI-CommercialIndexer/2.0)"}
    started_at = time.monotonic()

    try:
        with httpx.Client(timeout=httpx.Timeout(8.0, connect=3.5), follow_redirects=True, verify=False, headers=headers) as client:
            for path in ("", "/contact", "/contact-us", "/about"):
                if (time.monotonic() - started_at) >= 7.5:
                    break
                target = url if not path else urljoin(url.rstrip("/") + "/", path.lstrip("/"))
                try:
                    resp = client.get(target)
                    if resp.status_code >= 400:
                        continue
                    html = resp.text[:250_000]
                except Exception:
                    continue

                for m in EMAIL_RE.findall(html):
                    ce = clean_email(m)
                    if ce and ce not in emails:
                        emails.append(ce)
                for key, pat in SOCIAL_PATTERNS.items():
                    if key not in socials:
                        sm = pat.search(html)
                        if sm:
                            socials[key] = sm.group(0).rstrip("/")
                if len(emails) >= 3 and len(socials) >= 2:
                    break
    except Exception:
        pass

    return {
        "id": lead["id"],
        "found": bool(emails or socials),
        "email": emails[0] if emails else "",
        "all_emails": emails[:8],
        "socials": socials,
    }


def run_work_safe_email_enrichment(db: ClusterDB, max_sites: int = 40, workers: int = 4) -> Dict[str, Any]:
    """
    Crawls up to `max_sites` websites lacking emails using gentle Work-Safe concurrency (<= 4 threads),
    updates SQLite `email` + `raw_json` socials, and recomputes normalized 0-100 quality scores.
    """
    with db._lock:
        rows = db._conn.execute(
            """
            SELECT id, country, state, zone, category, name, phone, phone_normalized, email,
                   website, address, source_engine, raw_json, COALESCE(enrich_attempts, 0) AS enrich_attempts
            FROM leads
            WHERE TRIM(COALESCE(website, '')) != ''
              AND TRIM(COALESCE(email, '')) = ''
              AND COALESCE(enrich_attempts, 0) < 2
            ORDER BY quality_score DESC, updated_at DESC
            LIMIT ?
            """,
            (max(1, min(int(max_sites), 250)),),
        ).fetchall()
    targets = [dict(r) for r in rows]
    if not targets:
        return {"ok": True, "scanned": 0, "emails_unlocked": 0, "socials_unlocked": 0}

    results: List[Dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=max(1, min(int(workers), 6))) as pool:
        futs = {pool.submit(_crawl_single_site, t): t for t in targets}
        for fut in as_completed(futs):
            try:
                results.append(fut.result())
            except Exception:
                pass

    emails_unlocked = 0
    socials_unlocked = 0
    by_id = {t["id"]: t for t in targets}

    now_ts = time.time()
    with db._lock:
        for res in results:
            orig = by_id.get(res["id"])
            if not orig:
                continue
            if not res.get("found"):
                db._conn.execute(
                    """
                    UPDATE leads
                    SET enrich_attempts = COALESCE(enrich_attempts, 0) + 1,
                        last_enriched_at = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (now_ts, now_ts, orig["id"]),
                )
                continue
            try:
                rj = json.loads(orig.get("raw_json") or "{}")
            except Exception:
                rj = {}
            new_email = res.get("email") or orig.get("email") or ""
            if new_email and not orig.get("email"):
                emails_unlocked += 1
            if res.get("all_emails"):
                merged_em = list(dict.fromkeys([*(rj.get("emails") or []), *res["all_emails"]]))
                rj["emails"] = merged_em[:10]
            for sk, sv in (res.get("socials") or {}).items():
                if sv and not rj.get(sk):
                    rj[sk] = sv
                    socials_unlocked += 1
            rj["email"] = new_email
            cleaned = clean_lead_record({**rj, **orig, "email": new_email}, default_country=orig.get("country") or "IN", default_state=orig.get("state") or "", default_zone=orig.get("zone") or "", default_category=orig.get("category") or "")
            cleaned.pop("raw_json", None)
            db._conn.execute(
                """
                UPDATE leads
                SET email = ?,
                    quality_score = ?,
                    raw_json = ?,
                    enrich_attempts = COALESCE(enrich_attempts, 0) + 1,
                    last_enriched_at = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (cleaned["email"], float(cleaned["quality_score"]), json.dumps(cleaned, ensure_ascii=False), now_ts, now_ts, orig["id"]),
            )
        db._conn.commit()

    return {
        "ok": True,
        "scanned": len(targets),
        "emails_unlocked": emails_unlocked,
        "socials_unlocked": socials_unlocked,
    }
