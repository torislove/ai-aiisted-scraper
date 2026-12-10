"""
windows-cluster/swarm_bus.py
Phase 5 Cluster Swarm Bus:
  - Outbound Exit-IP Hash Governor & shared <1s HTTP 429 Cooldown Circuit Breaker
  - HTTP/2 keep-alive shared client config (graceful when h2 is absent)
  - Hierarchical ScraperAI-3B batched inference (10-15 leads/prompt) + obfuscated contact fallback
  - 3B -> 7B low-confidence (< 0.75) escalation & active-learning hard_examples_delta.jsonl flywheel
  - Autonomous 7B Swarm Strategist directives & regional search synonym expansion
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import threading
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx

from lead_cleaner import assess_lead_genuineness, compute_lead_quality

DEFAULT_HEALTHY_PIVOT_ORDER = [
    "gmap_direct",
    "gosom",
    "osm_poi",
    "justdial",
    "indiamart",
    "practo_registry",
    "serp_social",
]

REGIONAL_EVENT_SYNONYMS: Dict[str, List[str]] = {
    "Kalyana Mandapam": ["Function Hall", "Convention Hall", "Banquet Lawn", "Wedding Venue"],
    "Banquet Halls, Mandapams & Venues": ["Function Hall", "Kalyana Mandapam", "AC Convention Centre", "Marriage Garden"],
    "Tent House, Stage & Event Decoration": ["Shamiyana Suppliers", "Pendal Contractors", "Wedding Stage Decorators"],
    "Catering Services & Food Caterers": ["Wedding Caterers", "Outdoor Catering", "Veg & Non-Veg Catering"],
    "Photographers, Studios & Videography": ["Candid Wedding Photographers", "Pre Wedding Shoots", "Drone Videography"],
}

_EXIT_IP_CACHE: Dict[str, Any] = {"hash": "", "ts": 0.0}
_IP_LOCK = threading.Lock()


def get_http_client_kwargs(timeout: float = 15.0) -> Dict[str, Any]:
    """Builds shared persistent keep-alive httpx settings with HTTP/2 if h2 is installed."""
    has_h2 = importlib.util.find_spec("h2") is not None
    return {
        "timeout": float(timeout),
        "http2": has_h2,
        "limits": httpx.Limits(max_keepalive_connections=32, max_connections=64, keepalive_expiry=30.0),
    }


def detect_outbound_exit_ip(force: bool = False) -> str:
    """
    Detects and hashes this PC's outbound public IPv4 (`exit_ip_hash`) every 10 minutes
    so PCs on the same home Wi-Fi share engine cooldown buckets while 5G-tethered PCs
    get their own independent high-speed rate-limit bucket.
    """
    override = str(os.getenv("EXIT_IP_OVERRIDE", "")).strip()
    if override:
        return hashlib.sha256(override.encode("utf-8")).hexdigest()[:12]

    now = time.time()
    with _IP_LOCK:
        if not force and _EXIT_IP_CACHE["hash"] and (now - float(_EXIT_IP_CACHE["ts"])) < 600.0:
            return str(_EXIT_IP_CACHE["hash"])

    ip_val = ""
    if os.getenv("DISABLE_PUBLIC_IP_PROBE", "0") != "1":
        for probe_url in ("https://api.ipify.org", "https://icanhazip.com"):
            try:
                with httpx.Client(timeout=2.5) as client:
                    r = client.get(probe_url)
                    if r.status_code == 200 and r.text.strip():
                        cand = r.text.strip().splitlines()[0].strip()
                        if len(cand) <= 48 and "." in cand:
                            ip_val = cand
                            break
            except Exception:
                continue

    if not ip_val:
        ip_val = os.getenv("LOCAL_ROUTER_IP_GROUP", "router_shared_default")
    hashed = hashlib.sha256(ip_val.encode("utf-8")).hexdigest()[:12]
    with _IP_LOCK:
        _EXIT_IP_CACHE["hash"] = hashed
        _EXIT_IP_CACHE["ts"] = now
    return hashed


class SwarmBusState:
    """Thread-safe coordinator state for shared Exit-IP cooldowns, swarm signals & strategist counters."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.node_exit_ips: Dict[int, str] = {}
        self.ip_engine_cooldowns: Dict[Tuple[str, str], float] = {}
        self.counters: Dict[str, int] = {
            "quadrants_split_count": 0,
            "categories_pruned_count": 0,
            "escalations_3b_to_7b": 0,
            "work_steals_count": 0,
            "wal_checkpoints_count": 0,
            "cooldown_pivots_count": 0,
        }
        self.recent_signals: List[Dict[str, Any]] = []

    def update_node_exit_ip(self, node_id: int, exit_ip_hash: str) -> None:
        if not exit_ip_hash:
            return
        with self._lock:
            self.node_exit_ips[int(node_id)] = str(exit_ip_hash).strip()

    def inc_counter(self, key: str, delta: int = 1) -> int:
        with self._lock:
            self.counters[key] = int(self.counters.get(key) or 0) + int(delta)
            return self.counters[key]

    def report_cooldown(
        self,
        exit_ip_hash: str,
        engine: str,
        duration_sec: float = 90.0,
        source_node: int = 1,
        reason: str = "http_429",
    ) -> Dict[str, Any]:
        ip_key = str(exit_ip_hash or "router_shared_default").strip()
        eng_key = str(engine or "").strip().lower()
        until = time.time() + max(10.0, float(duration_sec or 90.0))
        with self._lock:
            self.ip_engine_cooldowns[(ip_key, eng_key)] = max(
                float(self.ip_engine_cooldowns.get((ip_key, eng_key)) or 0.0),
                until,
            )
            self.counters["cooldown_pivots_count"] = int(self.counters.get("cooldown_pivots_count") or 0) + 1
            sig = {
                "exit_ip_hash": ip_key,
                "engine": eng_key,
                "until": round(until, 2),
                "source_node": int(source_node),
                "reason": reason,
                "pivots": self.get_healthy_pivots_locked(ip_key),
                "ts": round(time.time(), 2),
            }
            self.recent_signals = (self.recent_signals + [sig])[-40:]
            return sig

    def is_engine_cooled_down(self, exit_ip_hash: str, engine: str) -> bool:
        now = time.time()
        ip_key = str(exit_ip_hash or "").strip()
        eng_key = str(engine or "").strip().lower()
        with self._lock:
            until = float(self.ip_engine_cooldowns.get((ip_key, eng_key)) or 0.0)
            if until <= now:
                self.ip_engine_cooldowns.pop((ip_key, eng_key), None)
                return False
            return True

    def get_cooldowns_for_ip(self, exit_ip_hash: str) -> List[str]:
        now = time.time()
        ip_key = str(exit_ip_hash or "").strip()
        out: List[str] = []
        with self._lock:
            expired = []
            for (ip_h, eng), until in self.ip_engine_cooldowns.items():
                if until <= now:
                    expired.append((ip_h, eng))
                elif ip_h == ip_key:
                    out.append(eng)
            for k in expired:
                self.ip_engine_cooldowns.pop(k, None)
        return sorted(set(out))

    def get_healthy_pivots_locked(self, exit_ip_hash: str) -> List[str]:
        now = time.time()
        cooled = {
            eng for (ip_h, eng), until in self.ip_engine_cooldowns.items()
            if ip_h == exit_ip_hash and until > now
        }
        return [e for e in DEFAULT_HEALTHY_PIVOT_ORDER if e not in cooled]

    def snapshot(self) -> Dict[str, Any]:
        now = time.time()
        with self._lock:
            active_cooldowns: Dict[str, List[str]] = defaultdict(list)
            expired = []
            for (ip_h, eng), until in self.ip_engine_cooldowns.items():
                if until <= now:
                    expired.append((ip_h, eng))
                else:
                    active_cooldowns[ip_h].append(f"{eng} ({int(until - now)}s)")
            for k in expired:
                self.ip_engine_cooldowns.pop(k, None)
            unique_ips = sorted(set(v for v in self.node_exit_ips.values() if v))
            return {
                "active_exit_ips": unique_ips or ["local_router"],
                "active_exit_ip_count": max(1, len(unique_ips)),
                "node_exit_ips": dict(self.node_exit_ips),
                "engine_cooldowns_by_ip": dict(active_cooldowns),
                **dict(self.counters),
                "recent_signals": list(self.recent_signals[-8:]),
            }


def _strip_json_array(raw_text: str) -> Optional[List[Dict[str, Any]]]:
    txt = str(raw_text or "").strip()
    m = re.search(r"\[[\s\S]*\]", txt)
    if not m:
        return None
    try:
        arr = json.loads(m.group(0))
        return arr if isinstance(arr, list) else None
    except Exception:
        return None


def _strip_json_obj(raw_text: str) -> Optional[Dict[str, Any]]:
    txt = str(raw_text or "").strip()
    m = re.search(r"\{[\s\S]*\}", txt)
    if not m:
        return None
    try:
        obj = json.loads(m.group(0))
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def append_hard_example_delta(
    vault_dir: str | Path,
    example: Dict[str, Any],
    source_tag: str = "3b_to_7b_escalation",
) -> Dict[str, Any]:
    """Appends deduplicated high-signal delta training row into hard_examples_delta.jsonl."""
    base = Path(vault_dir) / "custom_model_training"
    base.mkdir(parents=True, exist_ok=True)
    delta_path = base / "hard_examples_delta.jsonl"

    entity_key = str(
        example.get("entity_key")
        or example.get("phone_normalized")
        or example.get("place_id")
        or example.get("id")
        or hashlib.sha1(json.dumps(example, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    ).strip()

    existing_keys: set[str] = set()
    total_count = 0
    if delta_path.exists():
        for ln in delta_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            if not ln.strip():
                continue
            total_count += 1
            try:
                row = json.loads(ln)
                ek = str(row.get("entity_key") or "").strip()
                if ek:
                    existing_keys.add(ek)
            except Exception:
                continue

    if entity_key in existing_keys:
        return {
            "appended": False,
            "duplicate": True,
            "delta_examples_count": total_count,
            "ready_for_retrain": total_count >= 2000,
            "path": str(delta_path),
        }

    row_obj = {
        "entity_key": entity_key,
        "source_tag": source_tag,
        "created_at": round(time.time(), 2),
        "messages": example.get("messages") or [
            {"role": "system", "content": "You are ScraperAI Swarm Judge. Resolve canonical Indian zone, state, category, and genuineness strictly from facts."},
            {"role": "user", "content": json.dumps(example.get("input") or example, ensure_ascii=False)},
            {"role": "assistant", "content": json.dumps(example.get("output") or example.get("resolution") or {}, ensure_ascii=False)},
        ],
    }
    with delta_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(row_obj, ensure_ascii=False) + "\n")
    new_total = total_count + 1
    return {
        "appended": True,
        "duplicate": False,
        "delta_examples_count": new_total,
        "ready_for_retrain": new_total >= 2000,
        "path": str(delta_path),
    }


def count_hard_example_deltas(vault_dir: str | Path) -> Dict[str, Any]:
    delta_path = Path(vault_dir) / "custom_model_training" / "hard_examples_delta.jsonl"
    if not delta_path.exists():
        return {"delta_examples_count": 0, "ready_for_retrain": False, "path": str(delta_path)}
    try:
        cnt = sum(1 for ln in delta_path.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip())
    except Exception:
        cnt = 0
    return {"delta_examples_count": cnt, "ready_for_retrain": cnt >= 2000, "path": str(delta_path)}


async def classify_batch_with_3b(
    leads: List[Dict[str, Any]],
    ollama_url: str = "http://127.0.0.1:11434",
    model_name: str = "qwen2.5:3b",
) -> List[Dict[str, Any]]:
    """
    Batches 10-15 leads in a single prompt (~6x faster than 1-lead-per-prompt)
    returning `{ id, canonical_category, trade_intent, quality_score, confidence, escalate }`.
    """
    chunk = list(leads[:15])
    if not chunk:
        return []

    compact_in = [
        {
            "id": str(x.get("id") or f"row_{i}"),
            "name": str(x.get("name") or "")[:90],
            "category": str(x.get("category") or "")[:60],
            "address": str(x.get("address") or "")[:120],
            "phone": str(x.get("phone") or ""),
            "email": str(x.get("email") or ""),
        }
        for i, x in enumerate(chunk)
    ]

    parsed_by_id: Dict[str, Dict[str, Any]] = {}
    if model_name and model_name != "none":
        prompt = (
            "Classify these B2B leads cleanly. Return ONLY a strict JSON array matching each input id:\n"
            '[{"id":"...","canonical_category":"...","trade_intent":"local_service|b2b_supplier|healthcare|events|hospitality|junk","quality_score":0-100,"confidence":0.0-1.0}]\n'
            f"Leads:\n{json.dumps(compact_in, ensure_ascii=False)}"
        )
        try:
            async with httpx.AsyncClient(**get_http_client_kwargs(timeout=10.0)) as client:
                r = await client.post(
                    f"{ollama_url.rstrip('/')}/api/chat",
                    json={
                        "model": model_name,
                        "stream": False,
                        "keep_alive": "20m",
                        "options": {"temperature": 0.1, "num_ctx": 4096, "num_predict": 600},
                        "messages": [
                            {"role": "system", "content": "Output strict JSON array only. No prose."},
                            {"role": "user", "content": prompt},
                        ],
                    },
                )
                if r.status_code == 200:
                    arr = _strip_json_array(r.json().get("message", {}).get("content", ""))
                    if arr:
                        for item in arr:
                            if isinstance(item, dict) and item.get("id"):
                                parsed_by_id[str(item["id"])] = item
        except Exception:
            pass

    results: List[Dict[str, Any]] = []
    for i, lead in enumerate(chunk):
        lid = str(lead.get("id") or f"row_{i}")
        ai = parsed_by_id.get(lid) or {}
        q_det = compute_lead_quality(lead)
        gen = assess_lead_genuineness(lead, target_state=str(lead.get("state") or ""))
        conf = float(ai.get("confidence") if ai.get("confidence") is not None else (0.86 if gen["is_genuine"] and q_det >= 45 else 0.58))
        results.append(
            {
                "id": lid,
                "canonical_category": str(ai.get("canonical_category") or lead.get("category") or "Commercial"),
                "trade_intent": str(ai.get("trade_intent") or ("junk" if not gen["is_genuine"] else "local_service")),
                "quality_score": float(ai.get("quality_score") if ai.get("quality_score") is not None else q_det),
                "confidence": round(max(0.0, min(1.0, conf)), 3),
                "escalate": conf < 0.75,
            }
        )
    return results


async def extract_obfuscated_contacts_with_3b(
    text_snippet: str,
    ollama_url: str = "http://127.0.0.1:11434",
    model_name: str = "qwen2.5:3b",
) -> Dict[str, Any]:
    """
    Fallback DOM/footer contact recovery when fast regex finds 0 emails.
    Feeds <= 1500 chars to ScraperAI-3B to recover `[at]/[dot]` emails, WhatsApp, and owner names.
    """
    clean_snip = re.sub(r"\s+", " ", str(text_snippet or "")).strip()[:1500]
    if not clean_snip:
        return {"emails": [], "whatsapp": "", "owner_name": ""}

    # Quick deterministic de-obfuscation first (handles "info [at] domain [dot] in")
    deobf = re.sub(r"\s*[\[\(]?\s*(?:at|@)\s*[\]\)]?\s*", "@", clean_snip, flags=re.I)
    deobf = re.sub(r"\s*[\[\(]?\s*dot\s*[\]\)]?\s*", ".", deobf, flags=re.I)
    emails = sorted(set(re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", deobf)))
    wa_m = re.search(r"wa\.me/(\d{10,15})", clean_snip, flags=re.I)
    wa = f"https://wa.me/{wa_m.group(1)}" if wa_m else ""

    if not emails and model_name and model_name != "none":
        try:
            async with httpx.AsyncClient(**get_http_client_kwargs(timeout=6.0)) as client:
                r = await client.post(
                    f"{ollama_url.rstrip('/')}/api/chat",
                    json={
                        "model": model_name,
                        "stream": False,
                        "keep_alive": "15m",
                        "options": {"temperature": 0.1, "num_ctx": 2048, "num_predict": 180},
                        "messages": [
                            {"role": "system", "content": 'Extract contact JSON only: {"emails":[],"whatsapp":"","owner_name":""}'},
                            {"role": "user", "content": clean_snip},
                        ],
                    },
                )
                if r.status_code == 200:
                    obj = _strip_json_obj(r.json().get("message", {}).get("content", ""))
                    if obj:
                        emails = [str(e).strip().lower() for e in (obj.get("emails") or []) if "@" in str(e)]
                        wa = str(obj.get("whatsapp") or wa or "").strip()
                        return {"emails": emails[:3], "whatsapp": wa, "owner_name": str(obj.get("owner_name") or "").strip()}
        except Exception:
            pass
    return {"emails": emails[:3], "whatsapp": wa, "owner_name": ""}


async def escalate_low_confidence_to_7b(
    items: List[Dict[str, Any]],
    db: Any,
    ollama_url: str = "http://127.0.0.1:11434",
    model_name: str = "jarvis-master-brain",
    vault_dir: str | Path = r"E:\ScraperArchiveVault",
) -> List[Dict[str, Any]]:
    """
    Resolves low-confidence (< 0.75) 3B edge cases on Coordinator 7B with authoritative
    SQLite PIN/state ground truth, persists resolution to DB, and harvests a delta training example.
    """
    resolved: List[Dict[str, Any]] = []
    for item in items:
        lid = str(item.get("id") or "").strip()
        addr = str(item.get("address") or "")
        pin_m = re.search(r"\b([1-9]\d{5})\b", addr + " " + str(item.get("pincode") or ""))
        pin_info = db.lookup_india_pincode(pin_m.group(1)) if pin_m and hasattr(db, "lookup_india_pincode") else None
        gen = assess_lead_genuineness(item, target_state=(pin_info or {}).get("state") or str(item.get("state") or ""))

        res_state = str((pin_info or {}).get("state") or gen.get("resolved_state") or item.get("state") or "")
        res_zone = str(gen.get("resolved_zone") or (pin_info or {}).get("district") or item.get("zone") or "")
        res_cat = str(item.get("canonical_category") or item.get("category") or "Commercial")
        res_genuine = bool(gen.get("is_genuine", True))
        used_model = "sqlite_pin_7b_truth"

        if model_name and model_name != "none":
            try:
                async with httpx.AsyncClient(**get_http_client_kwargs(timeout=8.0)) as client:
                    ctx = {
                        "lead": {"name": item.get("name"), "address": addr, "category": item.get("category"), "confidence_3b": item.get("confidence")},
                        "sqlite_pin_truth": pin_info or {},
                    }
                    r = await client.post(
                        f"{ollama_url.rstrip('/')}/api/chat",
                        json={
                            "model": model_name,
                            "stream": False,
                            "keep_alive": "25m",
                            "options": {"temperature": 0.1, "num_ctx": 2048, "num_predict": 200},
                            "messages": [
                                {"role": "system", "content": 'Resolve ambiguous lead strictly using sqlite_pin_truth. Output JSON: {"canonical_category":"","is_genuine":true,"state":"","zone":"","confidence":0.95}'},
                                {"role": "user", "content": json.dumps(ctx, ensure_ascii=False)},
                            ],
                        },
                    )
                    if r.status_code == 200:
                        obj = _strip_json_obj(r.json().get("message", {}).get("content", ""))
                        if obj:
                            res_cat = str(obj.get("canonical_category") or res_cat)
                            res_genuine = bool(obj.get("is_genuine", res_genuine))
                            if pin_info and pin_info.get("state"):
                                res_state = str(pin_info["state"])
                            elif obj.get("state"):
                                res_state = str(obj["state"])
                            res_zone = str(obj.get("zone") or res_zone)
                            used_model = model_name
            except Exception:
                pass

        res_row = {
            "id": lid,
            "state": res_state,
            "zone": res_zone,
            "canonical_category": res_cat,
            "is_genuine": res_genuine,
            "confidence": 0.94,
            "resolved_by": used_model,
        }
        if lid and hasattr(db, "apply_escalation_resolution"):
            db.apply_escalation_resolution(lid, state=res_state, zone=res_zone, category=res_cat, is_genuine=res_genuine)

        append_hard_example_delta(
            vault_dir,
            {
                "entity_key": lid or hashlib.sha1(f"{item.get('name')}|{addr}".encode("utf-8")).hexdigest()[:16],
                "input": item,
                "resolution": res_row,
            },
            source_tag="3b_to_7b_escalation",
        )
        resolved.append(res_row)
    return resolved


def run_strategist_cycle(db: Any, swarm_bus: SwarmBusState) -> Dict[str, Any]:
    """
    Analyzes live yield rates across states/categories/engines and emits Swarm Directives
    into SQLite `cluster_directives` (zero-hit rural pruning, regional Tier-1 synonyms, engine rebalancing).
    """
    directives: List[Dict[str, Any]] = []
    with db._lock:
        low_cat_rows = db._conn.execute(
            """
            SELECT state, category, COUNT(*) AS jobs_cnt, SUM(leads_found) AS total_leads
            FROM scrape_jobs
            WHERE status='completed'
            GROUP BY state, category
            HAVING jobs_cnt >= 4 AND COALESCE(total_leads, 0) = 0
            LIMIT 12
            """
        ).fetchall()
        eng_rows = db._conn.execute(
            """
            SELECT engine, SUM(leads_collected) AS total_leads, SUM(errors_count) AS errs
            FROM engine_health
            GROUP BY engine
            ORDER BY total_leads DESC
            LIMIT 8
            """
        ).fetchall()

    pruned_cats = [f"{r['state']}::{r['category']}" for r in low_cat_rows]
    if pruned_cats:
        d = {
            "id": f"dir_prune_{int(time.time())}",
            "directive_type": "PRUNE_CATEGORY_IN_TIER_C",
            "payload": {"zero_yield_categories": pruned_cats[:12], "reason": "0 leads across >=4 completed zones"},
        }
        directives.append(d)
        swarm_bus.inc_counter("categories_pruned_count", len(pruned_cats))

    ranked_engines = [r["engine"] for r in eng_rows if r["engine"]]
    if ranked_engines:
        directives.append(
            {
                "id": f"dir_eng_{int(time.time())}",
                "directive_type": "SHIFT_ENGINE_WEIGHT",
                "payload": {"preferred_order": ranked_engines, "synonyms": REGIONAL_EVENT_SYNONYMS},
            }
        )

    if hasattr(db, "save_cluster_directives") and directives:
        db.save_cluster_directives(directives)
    return {"ok": True, "directives_issued": len(directives), "directives": directives}
