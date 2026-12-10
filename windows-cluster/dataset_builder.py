"""
windows-cluster/dataset_builder.py
Enforces the 6 Gold Dataset Constitution Rules + Exact Zone & Genuineness Training Gates:
  1) Zero stale data leakage (builds strictly from live verified DB + active curriculum)
  2) Minimum lead genuineness & quality gate (strips zero-contact social stubs, HTML/blog junk, border spills)
  3) Stratified per-category balancing across Events (Tier 1), Hospitals (Tier 2), High-Value & Wildcards
  4) 6-Skill Instruction Schema (85% train / 10% val / 5% blind test holdout), INCLUDING contrastive
     GENUINE vs QUARANTINE training examples so the AI learns to verify zone accuracy & genuineness itself
  5) Full 28-field rich structured contact promotion (GPS, pincode, WhatsApp, socials, rating, reviews, business intent)
  6) Clean audit metrics surfaced before any multi-PC GPU training launches
"""

from __future__ import annotations

import hashlib
import json
import random
import re
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from db import ClusterDB
from estimator import get_country_psychology_synonyms
from google_categories import classify_category_tier
from lead_cleaner import assess_lead_genuineness, clean_lead_record


# Anti-Forgetting ("JSON Zombie") General Conversation, Native Tool-Calling & Coding Replay Examples (20% Mix)
GENERAL_REPLAY_EXAMPLES: List[Dict[str, str]] = [
    {
        "task": "general_conversation",
        "instruction": "Respond naturally as J.A.R.V.I.S., a dry-witted, razor-sharp British engineer and AI co-pilot.",
        "input": "Give me a quick pep talk before we expand to all Indian states tonight.",
        "output": "Every circuit is cool, every checkpoint is fsynced, and the cluster hasn't met a zone it couldn't map, sir. Keep your coffee warm and leave the heavy lifting to the nodes.",
    },
    {
        "task": "general_coding",
        "instruction": "Write clean, production-grade Python code.",
        "input": "Write a Python decorator to retry an async HTTP request on status 429 with exponential backoff.",
        "output": "```python\nimport asyncio, functools\n\ndef retry_429(max_attempts=3, base_delay=1.5):\n    def deco(fn):\n        @functools.wraps(fn)\n        async def wrapper(*args, **kwargs):\n            for attempt in range(max_attempts):\n                resp = await fn(*args, **kwargs)\n                if getattr(resp, 'status_code', 200) != 429 or attempt == max_attempts - 1:\n                    return resp\n                await asyncio.sleep(base_delay * (2 ** attempt))\n            return resp\n        return wrapper\n    return deco\n```",
    },
    {
        "task": "tool_calling_reasoning",
        "instruction": "For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags. Available tools: query_leads_db, start_zone_scrape, get_cluster_status, set_hud_view, trigger_email_enricher.",
        "input": "Check how many verified catering businesses in Arundelpet already have emails.",
        "output": "<tool_call>\n" + json.dumps({"name": "query_leads_db", "arguments": {"zone": "Arundelpet", "category": "Catering", "has_email": True, "limit": 10}}, ensure_ascii=False) + "\n</tool_call>",
    },
    {
        "task": "tool_calling_reasoning",
        "instruction": "For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags. Available tools: query_leads_db, start_zone_scrape, get_cluster_status, set_hud_view, trigger_email_enricher.",
        "input": "Switch the center hologram to the 4-node cluster grid and inspect live cluster status.",
        "output": "<tool_call>\n" + json.dumps({"name": "set_hud_view", "arguments": {"mode": "CLUSTER"}}, ensure_ascii=False) + "\n</tool_call>\n<tool_call>\n" + json.dumps({"name": "get_cluster_status", "arguments": {}}, ensure_ascii=False) + "\n</tool_call>",
    },
    {
        "task": "tool_calling_reasoning",
        "instruction": "For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags. Available tools: query_leads_db, start_zone_scrape, get_cluster_status, set_hud_view, trigger_email_enricher.",
        "input": "Launch a Tier-1 Events scrape wave across Brodipet in Andhra Pradesh.",
        "output": "<tool_call>\n" + json.dumps({"name": "start_zone_scrape", "arguments": {"state_name": "Andhra Pradesh", "max_zones": 3}}, ensure_ascii=False) + "\n</tool_call>",
    },
    {
        "task": "general_architecture",
        "instruction": "Explain distributed database safety simply without reciting JSON blobs.",
        "input": "Why does SQLite WAL synchronous=FULL protect us during sudden power cuts?",
        "output": "Think of WAL as an indestructible black-box flight recorder: every 25 leads and your exact job cursor are written sequentially and flushed to disk before commit returns, so even pulling the plug mid-scrape leaves zero corrupted pages on reboot.",
    },
    {
        "task": "general_coding",
        "instruction": "Write clean JavaScript/WebAudio code.",
        "input": "How do you drive a Three.js shader amplitude from a live Web Audio AnalyserNode?",
        "output": "```js\nconst data = new Uint8Array(analyser.frequencyBinCount);\nfunction tick() {\n  analyser.getByteFrequencyData(data);\n  const avg = data.reduce((a, b) => a + b, 0) / (data.length * 255);\n  uniforms.uEnergy.value = 0.3 + avg * 1.4;\n  requestAnimationFrame(tick);\n}\n```",
    },
]


def audit_training_dataset(
    db: ClusterDB,
    cold_dir: Path,
    train_dir: Path,
    min_quality: float = 45.0,
) -> Dict[str, Any]:
    with db._lock:
        rows = db._conn.execute(
            """
            SELECT country, state, zone, category, name, phone, email, website, address,
                   source_engine, quality_score, raw_json
            FROM leads
            ORDER BY updated_at DESC
            LIMIT 100000
            """
        ).fetchall()

    total_leads = len(rows)
    with_phone = with_email = with_web = with_gps = with_pincode = with_socials = 0
    verified_genuine = quarantined_stubs = zone_matched = qualified_total = routed_oob = 0
    cat_stats: Dict[tuple[str, str], Dict[str, int]] = {}
    tier_counts = {1: 0, 2: 0, 3: 0, 4: 0}

    for r in rows:
        try:
            rj = json.loads(r["raw_json"] or "{}")
        except Exception:
            rj = {}
        payload = {**rj, **dict(r)}
        audit = assess_lead_genuineness(payload, target_state=r["state"] or "")
        q = float(audit["genuineness_score"] or 0.0)
        tier = classify_category_tier(r["category"] or "")
        tier_counts[tier] += 1

        if r["phone"]:
            with_phone += 1
        if r["email"] or rj.get("emails"):
            with_email += 1
        if r["website"]:
            with_web += 1
        if audit["lat"] is not None:
            with_gps += 1
        if audit["pincode"]:
            with_pincode += 1
        if any(rj.get(k) for k in ("instagram", "facebook", "linkedin", "youtube", "whatsappLink")):
            with_socials += 1
        if audit["zone_match_verified"]:
            zone_matched += 1
        if audit.get("routed_to_true_zone") or rj.get("routed_to_true_zone"):
            routed_oob += 1
        if audit["is_genuine"]:
            verified_genuine += 1
        else:
            quarantined_stubs += 1

        is_qual = audit["is_genuine"] and (q >= float(min_quality) or (bool(r["phone"]) and (bool(r["email"]) or bool(r["website"]))))
        if is_qual:
            qualified_total += 1

        ck = (r["category"] or "General", r["state"] or "")
        st = cat_stats.setdefault(ck, {"cnt": 0, "qualified": 0, "genuine": 0, "tier": tier})
        st["cnt"] += 1
        st["qualified"] += 1 if is_qual else 0
        st["genuine"] += 1 if audit["is_genuine"] else 0

    top_cats = [
        {"category": k[0], "state": k[1], **v}
        for k, v in sorted(cat_stats.items(), key=lambda kv: (kv[1]["tier"], -kv[1]["cnt"]))
    ][:12]

    tree = db.get_structured_taxonomy_tree()

    stale_jsonl_rows = 0
    lt_path = train_dir / "leads_train.jsonl"
    if lt_path.exists():
        try:
            stale_jsonl_rows = sum(1 for ln in lt_path.read_text(encoding="utf-8").splitlines() if ln.strip())
        except Exception:
            pass

    gold_dir = cold_dir / "custom_model_training"
    gold_counts: Dict[str, int] = {}
    for split_name in ("train.jsonl", "val.jsonl", "test.jsonl"):
        sp = gold_dir / split_name
        if sp.exists():
            try:
                gold_counts[split_name] = sum(1 for ln in sp.read_text(encoding="utf-8").splitlines() if ln.strip())
            except Exception:
                gold_counts[split_name] = 0

    denom = max(1, total_leads)
    phone_pct = round(with_phone * 100.0 / denom, 1) if total_leads else 0.0
    email_pct = round(with_email * 100.0 / denom, 1) if total_leads else 0.0
    web_pct = round(with_web * 100.0 / denom, 1) if total_leads else 0.0
    gps_pct = round(with_gps * 100.0 / denom, 1) if total_leads else 0.0
    pincode_pct = round(with_pincode * 100.0 / denom, 1) if total_leads else 0.0
    socials_pct = round(with_socials * 100.0 / denom, 1) if total_leads else 0.0
    zone_accuracy_pct = round(zone_matched * 100.0 / denom, 1) if total_leads else 0.0
    genuine_pct = round(verified_genuine * 100.0 / denom, 1) if total_leads else 0.0

    recs: List[str] = []
    if quarantined_stubs > 0:
        recs.append(f"Quarantined {quarantined_stubs:,} unverified social/stub/border rows (excluded from clean exports, included as negative reject examples for AI accuracy).")
    if with_web > 100 and email_pct < 15.0:
        recs.append(f"Detected {with_web:,} official websites with only {email_pct}% emails — run 'Enrich Emails (Work-Safe)' before building final model.")
    if tier_counts[1] < 500:
        recs.append("Tier 1 Event-Related categories are prioritized first across all connected PCs to boost Event coverage before Tier 2 Hospitals.")
    if stale_jsonl_rows > total_leads + 500:
        recs.append(f"leads_train.jsonl has {stale_jsonl_rows:,} stale rows vs {total_leads:,} live leads — click 'Build Gold Dataset' to purge stale rows cleanly.")

    verdict = "ready_for_qlora" if (qualified_total >= 2000 and email_pct >= 10.0) else ("ready_with_warnings" if qualified_total >= 500 else "collect_more_leads")
    return {
        "ok": True,
        "total_live_leads": total_leads,
        "qualified_leads": qualified_total,
        "verified_genuine": verified_genuine,
        "quarantined_stubs": quarantined_stubs,
        "routed_oob_leads": routed_oob,
        "genuine_pct": genuine_pct,
        "zone_accuracy_pct": zone_accuracy_pct,
        "min_quality_gate": float(min_quality),
        "with_phone": with_phone,
        "with_email": with_email,
        "with_website": with_web,
        "with_gps": with_gps,
        "with_pincode": with_pincode,
        "with_socials": with_socials,
        "phone_pct": phone_pct,
        "email_pct": email_pct,
        "web_pct": web_pct,
        "gps_pct": gps_pct,
        "pincode_pct": pincode_pct,
        "socials_pct": socials_pct,
        "tier_lead_counts": {f"tier_{k}": v for k, v in tier_counts.items()},
        "stale_jsonl_rows": stale_jsonl_rows,
        "umbrellas_count": tree.get("umbrellas_count", 0),
        "categories_count": tree.get("sub_categories_count", 0),
        "top_categories": top_cats,
        "gold_dir": str(gold_dir),
        "gold_splits": gold_counts,
        "readiness_verdict": verdict,
        "recommendations": recs or ["Gold corpus healthy across Event/Hospital tiers, zones & genuineness checks. Ready for Multi-PC QLoRA -> GGUF training."],
    }


def _row_to_tasks(lead: Dict[str, Any], is_genuine: bool = True, reject_reasons: Optional[List[str]] = None) -> List[Dict[str, str]]:
    name = lead["name"]
    cat = lead["category"] or "Commercial Business"
    intent = lead.get("business_intent") or "Commercial Business & Service"
    zone = lead["zone"] or ""
    district = str(lead.get("district") or lead.get("city") or zone)
    state = lead["state"] or ""
    cc = lead["country"] or "IN"
    phone = lead["phone"] or ""
    email = lead["email"] or ""
    website = lead["website"] or ""
    addr = lead["address"] or ""
    pin = str(lead.get("pincode") or "")
    lat = lead.get("lat")
    lng = lead.get("lng")
    wa = str(lead.get("whatsappLink") or "")
    qscore = float(lead.get("quality_score") or 0.0)
    z_ok = bool(lead.get("zone_match_verified", True))

    if not is_genuine:
        reasons_str = ", ".join(reject_reasons or ["unverified_stub"])
        return [
            {
                "task": "verify_genuineness_and_zone",
                "instruction": "Audit whether this scraped business record is GENUINE & IN-ZONE or should be QUARANTINED.",
                "input": f"Name: {name} | Source: {lead.get('source_engine','')} | Claimed Zone: {zone}, {state} | Address: {addr or 'none'} | Phone: {phone or 'missing'} | Web: {website or 'missing'} | GPS: {lat},{lng}",
                "output": f"VERDICT: QUARANTINE / REJECT | Genuineness Score: {qscore:.1f}/100 | Reasons: {reasons_str} | Action: Exclude from verified exports.",
            }
        ]

    rich_payload = {
        "business_name": name,
        "place_id": str(lead.get("placeId") or lead.get("place_id") or ""),
        "business_intent": intent,
        "category": cat,
        "subcategory": lead.get("matchedSubcategory") or lead.get("subcategory") or cat,
        "country": cc,
        "state": state,
        "district": district,
        "zone": zone,
        "pincode": pin,
        "lat": lat,
        "lng": lng,
        "phone": phone,
        "whatsapp": wa,
        "email": email,
        "all_emails": lead.get("emails") or ([email] if email else []),
        "website": website,
        "instagram": lead.get("instagram") or "",
        "facebook": lead.get("facebook") or "",
        "linkedin": lead.get("linkedin") or "",
        "youtube": lead.get("youtube") or "",
        "rating": lead.get("rating"),
        "reviews_count": lead.get("reviewsCount"),
        "zone_match_verified": z_ok,
        "genuineness_score": qscore,
    }

    routed_flag = " | OOB Auto-Routed to True Zone" if lead.get("routed_to_true_zone") else ""
    return [
        {
            "task": "classify_business",
            "instruction": "Classify this verified commercial business into Business Intent & Category and return rich structured 28-field JSON.",
            "input": f"Name: {name} | Address: {addr or zone} | Zone: {zone}, {state}, {cc} | PIN: {pin or 'n/a'} | Web: {website or 'n/a'}",
            "output": json.dumps(rich_payload, ensure_ascii=False),
        },
        {
            "task": "verify_genuineness_and_zone",
            "instruction": "Audit whether this scraped business record is GENUINE and verify/assign its exact Zone, District & State.",
            "input": f"Name: {name} | Source: {lead.get('source_engine','')} | Claimed Zone: {zone}, {state} | Address: {addr or 'none'} | Phone: {phone or 'missing'} | Web: {website or 'missing'} | GPS: {lat},{lng} | PIN: {pin or 'n/a'}",
            "output": (
                f"VERDICT: GENUINE KEEP{routed_flag} | Genuineness Score: {qscore:.1f}/100 | "
                f"Resolved Location: {zone}, {state} (PIN: {pin or 'n/a'}) | "
                f"Contact Evidence: Phone={'Yes' if phone else 'No'}, Web={'Yes' if website else 'No'}, Email={'Yes' if email else 'Needs Enrich'}, GPS={'Yes' if lat else 'No'}."
            ),
        },
        {
            "task": "audit_quality",
            "instruction": "Audit this verified directory lead for contact completeness and next enrichment action.",
            "input": f"Business: {name} ({cat}) in {zone}, {state} | Phone: {phone or 'missing'} | Email: {email or 'missing'} | Web: {website or 'missing'}",
            "output": (
                f"Quality Score: {qscore:.1f}/100. Intent: {intent}. "
                f"Phone: {'verified' if phone else 'needs phone'}; "
                f"Email: {'verified' if email else ('run contact_enrich on ' + website if website else 'not listed')}; "
                f"WhatsApp: {'ready' if wa else 'none'}."
            ),
        },
        {
            "task": "grounded_qa",
            "instruction": "Answer strictly using LIVE FACTS below. Never guess or invent missing digits; report 'missing — run Email Enricher' if absent.",
            "input": f"LIVE FACTS -> Business: {name} | Zone: {zone}, {state} | Phone: {phone or 'missing'} | Email: {email or 'missing'} | Web: {website or 'missing'}",
            "output": (
                f"{name} in {zone}, {state}: Phone is {phone if phone else 'missing'}, "
                f"Email is {email if email else 'missing — run Email Enricher'}."
            ),
        },
    ]


def _is_synthetic_test_lead(raw: Dict[str, Any]) -> bool:
    name = str(raw.get("name") or "").strip().lower()
    email = str(raw.get("email") or "").strip().lower()
    web = str(raw.get("website") or "").strip().lower()
    phone = str(raw.get("phone") or "").strip()
    if "demo-biz" in email or "demo-biz" in web or "test@example.com" in email:
        return True
    if name.startswith("mock ") or "mock_" in name or phone.endswith("9876543210"):
        return True
    return False


def _collect_combined_leads(db: ClusterDB, cold_dir: Path, max_rows: int = 120000) -> tuple[List[Dict[str, Any]], int]:
    """Harvests real leads from Hot SQLite WAL + Cold Vault (*.db) + Training Lake (leads_master.jsonl)."""
    out: List[Dict[str, Any]] = []
    seen_keys = set()
    synthetic_filtered = 0

    def _push(row: Dict[str, Any]) -> None:
        nonlocal synthetic_filtered
        if len(out) >= max_rows:
            return
        if _is_synthetic_test_lead(row):
            synthetic_filtered += 1
            return
        nm = str(row.get("name") or "").strip().lower()
        ph = "".join(ch for ch in str(row.get("phone") or "") if ch.isdigit())[-10:]
        zn = str(row.get("zone") or "").strip().lower()
        cc = str(row.get("country") or "IN").upper()
        key = f"{cc}::{ph}" if len(ph) >= 7 else f"{cc}::{nm}::{zn}"
        if not nm or key in seen_keys:
            return
        seen_keys.add(key)
        out.append(row)

    # 1) Live Hot DB
    for raw in db.get_recent_structured_leads(limit=100000, min_quality=0.0):
        _push(raw)

    # 2) Cold Vault SQLite Shards (e.g. 56,617+ historical verified leads on E:\ScraperArchiveVault\vault\IN\*.db)
    vault_dir = cold_dir / "vault"
    if vault_dir.exists():
        for dbp in sorted(vault_dir.rglob("*.db")):
            if len(out) >= max_rows:
                break
            try:
                conn = sqlite3.connect(str(dbp))
                conn.row_factory = sqlite3.Row
                rows = conn.execute(
                    "SELECT country, state, district, zone, category, name, phone, email, website, address, pincode, lat, lng, source_engine, quality_score, raw_json FROM vault_leads LIMIT 50000"
                ).fetchall()
                conn.close()
                for r in rows:
                    _push(dict(r))
            except Exception:
                pass

    # 3) Training Lake JSONL (leads_master.jsonl — strictly non-synthetic real rows)
    lake_file = cold_dir / "training_lake" / "leads_master.jsonl"
    if lake_file.exists() and len(out) < max_rows:
        try:
            with open(lake_file, encoding="utf-8", errors="ignore") as fh:
                for ln in fh:
                    if len(out) >= max_rows:
                        break
                    if not ln.strip():
                        continue
                    try:
                        _push(json.loads(ln))
                    except Exception:
                        continue
        except Exception:
            pass

    return out, synthetic_filtered


def build_gold_training_corpus(
    db: ClusterDB,
    cold_dir: Path,
    train_dir: Path,
    min_quality: float = 45.0,
    max_per_category: int = 800,
) -> Dict[str, Any]:
    """
    Executes the 6 Training Constitution Rules + Contrastive Genuineness & Exact-Zone Verification
    fusing Live Hot DB + Cold Vault DBs + Training Lake into stratified 85/10/5 train/val/test JSONL.
    """
    raw_rows, synthetic_filtered = _collect_combined_leads(db, cold_dir, max_rows=120000)
    by_cat: Dict[str, List[Dict[str, Any]]] = {}
    quarantine_samples: List[Dict[str, Any]] = []
    rejected = 0

    for raw in raw_rows:
        try:
            rj = json.loads(raw.get("raw_json") or "{}")
        except Exception:
            rj = {}
        merged_raw = {**rj, **raw}
        cleaned = clean_lead_record(
            merged_raw,
            default_country=raw.get("country") or "IN",
            default_state=raw.get("state") or "",
            default_zone=raw.get("zone") or "",
            default_category=raw.get("category") or "",
        )
        q = float(cleaned.get("quality_score") or 0.0)
        is_gen = bool(cleaned.get("is_genuine", False))
        if not cleaned["name"] or not is_gen or q < float(min_quality):
            rejected += 1
            if cleaned["name"] and not is_gen and len(quarantine_samples) < 400:
                quarantine_samples.append(cleaned)
            continue
        cat_key = cleaned["category"] or "General"
        bucket = by_cat.setdefault(cat_key, [])
        if len(bucket) < int(max_per_category):
            bucket.append(cleaned)

    all_examples: List[Dict[str, str]] = []
    seen_hashes = set()

    def add_example(ex: Dict[str, str]) -> None:
        sig = hashlib.sha1(f"{ex['instruction']}||{ex['input']}".encode("utf-8", errors="ignore")).hexdigest()
        if sig not in seen_hashes:
            seen_hashes.add(sig)
            all_examples.append(ex)

    kept_leads: List[Dict[str, Any]] = []
    entity_groups: Dict[str, List[Dict[str, str]]] = {}
    curriculum_examples: List[Dict[str, str]] = []
    replay_examples: List[Dict[str, str]] = list(GENERAL_REPLAY_EXAMPLES)

    def _dedup_push(target_list: List[Dict[str, str]], ex: Dict[str, str]) -> None:
        sig = hashlib.sha1(f"{ex['instruction']}||{ex['input']}".encode("utf-8", errors="ignore")).hexdigest()
        if sig not in seen_hashes:
            seen_hashes.add(sig)
            target_list.append(ex)

    for cat_key, items in by_cat.items():
        for lead in items:
            kept_leads.append(lead)
            ekey = lead.get("placeId") or lead.get("phone_normalized") or f"{lead['name'].lower()}::{lead['zone'].lower()}"
            grp = entity_groups.setdefault(str(ekey), [])
            for ex in _row_to_tasks(lead, is_genuine=True):
                _dedup_push(grp, ex)

    neg_cap = min(len(quarantine_samples), max(20, len(kept_leads) // 4))
    for q_item in quarantine_samples[:neg_cap]:
        ekey = f"neg::{q_item['name'].lower()}::{q_item['zone'].lower()}"
        grp = entity_groups.setdefault(ekey, [])
        for ex in _row_to_tasks(q_item, is_genuine=False, reject_reasons=q_item.get("genuineness_reasons")):
            _dedup_push(grp, ex)

    # Inject Tier-Tagged Taxonomies & Buyer Psychology Synonyms (40% Code + Curriculum Bucket)
    tree = db.get_structured_taxonomy_tree()
    for u in tree.get("umbrellas") or []:
        u_name = u["umbrella"]
        for su in u.get("sub_umbrellas") or []:
            su_name = su["sub_umbrella"]
            for it in su.get("items") or []:
                sc = it["sub_category"]
                syns = it.get("synonyms") or []
                in_syns = get_country_psychology_synonyms("IN", sc)
                merged_syns = list(dict.fromkeys([*syns, *in_syns]))[:10]
                tier = classify_category_tier(sc, u_name)
                _dedup_push(
                    curriculum_examples,
                    {
                        "task": "taxonomy_expansion",
                        "instruction": "Map this sub-category into its Priority Tier, Canonical Umbrella, and local Indian search synonyms.",
                        "input": f"Sub-Category: {sc}",
                        "output": f"Tier {tier} | Umbrella: {u_name} > Sub-Umbrella: {su_name} | Search Synonyms: {', '.join(merged_syns)}",
                    },
                )

    try:
        from code_trainer import inspect_codebase_playbooks
        for pb in inspect_codebase_playbooks():
            if pb.get("instruction") and pb.get("output"):
                _dedup_push(
                    curriculum_examples,
                    {
                        "task": "orchestrator_codebase",
                        "instruction": str(pb["instruction"]),
                        "input": f"Module: {pb.get('module', 'core')}",
                        "output": str(pb["output"]),
                    },
                )
    except Exception:
        pass

    curr_path = train_dir / "curriculum_knowledge.jsonl"
    if curr_path.exists():
        for ln in curr_path.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            try:
                row = json.loads(ln)
                if row.get("instruction") and row.get("output"):
                    _dedup_push(
                        curriculum_examples,
                        {
                            "task": "orchestrator_knowledge",
                            "instruction": str(row["instruction"]),
                            "input": str(row.get("input") or ""),
                            "output": str(row["output"]),
                        },
                    )
            except Exception:
                pass

    # Re-index entity groups by composite (phone_normalized, place_id, domain) using union-find
    # so ZERO phone, place_id, or website domain ever overlaps across train / val / test.
    def _norm_domain(url: str) -> str:
        u = str(url or "").strip().lower()
        if not u:
            return ""
        if not u.startswith(("http://", "https://")):
            u = "http://" + u
        host = (urlparse(u).netloc or "").split(":")[0].lstrip("www.")
        return host

    # Map existing entity_groups cleanly into merged buckets via phone/place_id/domain
    merged_groups: Dict[str, List[Dict[str, str]]] = {}
    key_to_gid: Dict[str, str] = {}
    for lead in kept_leads:
        ph = re.sub(r"\D+", "", str(lead.get("phone_normalized") or lead.get("phone") or ""))[-10:]
        pid = str(lead.get("placeId") or lead.get("place_id") or "").strip()
        dom = _norm_domain(str(lead.get("website") or ""))
        ekey = str(lead.get("placeId") or lead.get("phone_normalized") or f"{lead['name'].lower()}::{lead['zone'].lower()}")
        toks = [t for t in (f"ph:{ph}" if len(ph) >= 7 else "", f"pid:{pid}" if pid else "", f"dom:{dom}" if dom else "") if t]
        gid = next((key_to_gid[t] for t in toks if t in key_to_gid), None) or ekey
        for t in toks:
            key_to_gid[t] = gid
        if ekey in entity_groups:
            merged_groups.setdefault(gid, []).extend(entity_groups.pop(ekey))
    for rem_k, rem_exs in entity_groups.items():
        merged_groups.setdefault(rem_k, []).extend(rem_exs)

    rng = random.Random(42)
    group_keys = list(merged_groups.keys())
    rng.shuffle(group_keys)
    gk_n = len(group_keys)
    gk_tr = max(1, int(gk_n * 0.85))
    gk_va = max(0, int(gk_n * 0.10))

    raw_train_leads = [ex for k in group_keys[:gk_tr] for ex in merged_groups[k]]
    raw_val_leads = [ex for k in group_keys[gk_tr : gk_tr + gk_va] for ex in merged_groups[k]]
    raw_test_leads = [ex for k in group_keys[gk_tr + gk_va :] for ex in merged_groups[k]]

    rng.shuffle(curriculum_examples)
    c_n = len(curriculum_examples)
    c_tr_n = max(1, int(c_n * 0.85)) if c_n else 0
    c_va_n = int(c_n * 0.10) if c_n else 0
    curr_tr, curr_va, curr_te = curriculum_examples[:c_tr_n], curriculum_examples[c_tr_n : c_tr_n + c_va_n], curriculum_examples[c_tr_n + c_va_n :]

    def _balance_40_40_20(lead_part: List[Dict[str, str]], curr_part: List[Dict[str, str]], rep_pool: List[Dict[str, str]]) -> List[Dict[str, str]]:
        # Match exact 40% Leads / 40% Code+Curriculum / 20% General Replay within each split cleanly
        if not lead_part and not curr_part:
            return []
        base_unit = max(len(lead_part), len(curr_part), 4)
        # Keep lead_part exact without duplicating entities across splits; expand/trim curr & replay to 40/40/20
        l_cnt = len(lead_part) if lead_part else base_unit
        c_cnt = l_cnt
        r_cnt = max(2, round(l_cnt * 0.5))
        l_out = list(lead_part) if lead_part else []
        c_out = [curr_part[i % len(curr_part)] for i in range(c_cnt)] if curr_part else []
        r_out = [rep_pool[i % len(rep_pool)] for i in range(r_cnt)] if rep_pool else []
        combined = l_out + c_out + r_out
        rng.shuffle(combined)
        return combined

    r_tr_p = [replay_examples[i] for i in range(len(replay_examples)) if i % 5 != 4] or list(replay_examples)
    r_va_p = [replay_examples[-2]] if len(replay_examples) >= 2 else list(replay_examples)
    r_te_p = [replay_examples[-1]] if replay_examples else list(replay_examples)

    train_set = _balance_40_40_20(raw_train_leads, curr_tr, r_tr_p)
    val_set = _balance_40_40_20(raw_val_leads, curr_va or curr_tr, r_va_p)
    test_set = _balance_40_40_20(raw_test_leads, curr_te or curr_tr, r_te_p)
    n = len(train_set) + len(val_set) + len(test_set)

    gold_dir = cold_dir / "custom_model_training"
    gold_dir.mkdir(parents=True, exist_ok=True)
    split_hashes: Dict[str, str] = {}
    for fname, subset in (("train.jsonl", train_set), ("val.jsonl", val_set), ("test.jsonl", test_set)):
        payload_txt = "\n".join(json.dumps(x, ensure_ascii=False) for x in subset) + ("\n" if subset else "")
        (gold_dir / fname).write_text(payload_txt, encoding="utf-8")
        split_hashes[fname] = hashlib.sha256(payload_txt.encode("utf-8")).hexdigest()

    audit_split = audit_corpus_split(gold_dir)
    manifest = {
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "splits": {"train": len(train_set), "val": len(val_set), "test": len(test_set)},
        "sha256": split_hashes,
        "audit": audit_split,
    }
    (gold_dir / "corpus_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # Purge stale leads_train.jsonl and replace cleanly with strictly verified genuine rows
    train_dir.mkdir(parents=True, exist_ok=True)
    lt_path = train_dir / "leads_train.jsonl"
    lt_rows = [
        json.dumps(
            {
                "instruction": "Classify & verify extracted commercial lead",
                "input": f"Name: {l['name']} | Zone: {l['zone']}, {l['state']} | PIN: {l.get('pincode','')} | Web: {l['website']}",
                "output": json.dumps(
                    {
                        "business_intent": l.get("business_intent"),
                        "category": l["category"],
                        "phone": l["phone"],
                        "whatsapp": l.get("whatsappLink", ""),
                        "email": l["email"],
                        "lat": l.get("lat"),
                        "lng": l.get("lng"),
                        "quality": l["quality_score"],
                        "is_genuine": True,
                    },
                    ensure_ascii=False,
                ),
            },
            ensure_ascii=False,
        )
        for l in kept_leads
    ]
    lt_path.write_text("\n".join(lt_rows) + ("\n" if lt_rows else ""), encoding="utf-8")

    return {
        "ok": True,
        "gold_dir": str(gold_dir),
        "qualified_leads_used": len(kept_leads),
        "synthetic_filtered": synthetic_filtered,
        "negative_quarantine_examples": neg_cap,
        "rejected_low_quality": rejected,
        "categories_balanced": len(by_cat),
        "mix_ratio": {
            "leads_40": len(raw_train_leads),
            "code_curriculum_40": audit_split.get("train_code_count", 0),
            "general_replay_20": audit_split.get("train_replay_count", 0),
        },
        "zero_entity_leakage_split": audit_split.get("zero_leakage", True),
        "corpus_audit": audit_split,
        "manifest_path": str(gold_dir / "corpus_manifest.json"),
        "total_training_examples": n,
        "splits": {"train": len(train_set), "val": len(val_set), "test": len(test_set)},
    }


def audit_corpus_split(gold_dir: Path) -> Dict[str, Any]:
    """Audits valid JSONL, 40/40/20 mix (+/-3%), zero quality<45 positives, and zero train/test entity leakage."""
    splits: Dict[str, List[Dict[str, Any]]] = {}
    valid_jsonl = True
    for fn in ("train.jsonl", "val.jsonl", "test.jsonl"):
        fp = gold_dir / fn
        items: List[Dict[str, Any]] = []
        if fp.exists():
            for ln in fp.read_text(encoding="utf-8").splitlines():
                if not ln.strip():
                    continue
                try:
                    items.append(json.loads(ln))
                except Exception:
                    valid_jsonl = False
        splits[fn] = items

    def _sig_sets(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
        phones, pids, doms = set(), set(), set()
        low_q_positives = 0
        for r in rows:
            if str(r.get("task") or "") == "classify_business":
                try:
                    out = json.loads(str(r.get("output") or "{}"))
                    if float(out.get("genuineness_score") or 100.0) < 45.0:
                        low_q_positives += 1
                    ph = re.sub(r"\D+", "", str(out.get("phone") or ""))[-10:]
                    if len(ph) >= 7:
                        phones.add(ph)
                    pid = str(out.get("place_id") or "").strip()
                    if pid:
                        pids.add(pid)
                    w = str(out.get("website") or "").lower().strip()
                    if w:
                        h = (urlparse(w if w.startswith("http") else "http://" + w).netloc or "").split(":")[0].lstrip("www.")
                        if h:
                            doms.add(h)
                except Exception:
                    pass
        return {"phones": phones, "place_ids": pids, "domains": doms, "low_q_positives": low_q_positives}

    tr_s = _sig_sets(splits["train.jsonl"])
    va_s = _sig_sets(splits["val.jsonl"])
    te_s = _sig_sets(splits["test.jsonl"])
    leak_phones = tr_s["phones"] & te_s["phones"]
    leak_pids = tr_s["place_ids"] & te_s["place_ids"]
    leak_doms = tr_s["domains"] & te_s["domains"]
    low_q_total = tr_s["low_q_positives"] + va_s["low_q_positives"] + te_s["low_q_positives"]

    lead_tasks = {"classify_business", "verify_genuineness_and_zone", "audit_quality", "grounded_qa"}
    code_tasks = {"taxonomy_expansion", "orchestrator_knowledge", "orchestrator_codebase"}
    rep_tasks = {"general_conversation", "general_coding", "tool_calling_reasoning", "general_architecture"}

    tr = splits["train.jsonl"]
    tr_n = max(1, len(tr))
    c_lead = sum(1 for r in tr if r.get("task") in lead_tasks)
    c_code = sum(1 for r in tr if r.get("task") in code_tasks)
    c_rep = sum(1 for r in tr if r.get("task") in rep_tasks)

    pct_lead = round(c_lead * 100.0 / tr_n, 2)
    pct_code = round(c_code * 100.0 / tr_n, 2)
    pct_rep = round(c_rep * 100.0 / tr_n, 2)
    ratio_ok = (37.0 <= pct_lead <= 43.0) and (37.0 <= pct_code <= 43.0) and (17.0 <= pct_rep <= 23.0)

    return {
        "valid_jsonl": valid_jsonl,
        "zero_leakage": (len(leak_phones) == 0 and len(leak_pids) == 0 and len(leak_doms) == 0),
        "low_quality_positives": low_q_total,
        "leaked_phones": len(leak_phones),
        "leaked_place_ids": len(leak_pids),
        "leaked_domains": len(leak_doms),
        "train_lead_count": c_lead,
        "train_code_count": c_code,
        "train_replay_count": c_rep,
        "train_mix_pct": {"leads": pct_lead, "code": pct_code, "replay": pct_rep},
        "ratio_within_40_40_20": ratio_ok,
    }
