"""
windows-cluster/scraper_hook.py
Pluggable scraper execution hook implementing:
  run_scraper_engine(job, checkpoint, save_checkpoint_fn)
Flushes leads & checkpoint_json atomically every 25 records, forwards live
12-engine telemetry into SQLite engine_health, and honors LLM cooldowns.
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional

from estimator import get_country_psychology_synonyms
import httpx


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")


async def _get_ai_assisted_synonyms(job: Dict[str, Any], db: Any = None, interactive_ts: float = 0.0) -> List[str]:
    """
    Combines country buyer psychology synonyms with cached local Ollama vernacular trade synonyms
    for `(country, state, category)` without blocking interactive voice chat.
    """
    cc = str(job.get("country") or "IN").upper()
    st = str(job.get("state") or "").strip()
    cat = str(job.get("category") or "").strip()
    base = list(get_country_psychology_synonyms(cc, cat))
    if not db or not cat or os.getenv("SCRAPER_BRIDGE_MODE", "real").lower() == "mock":
        return base

    cache_key = f"ai_syn::{cc}::{cat}"
    try:
        cached = db.get_meta(cache_key, "")
        if cached:
            parsed = json.loads(cached)
            if isinstance(parsed, list) and parsed:
                return list(dict.fromkeys([*base, *[str(x).strip() for x in parsed if str(x).strip()]]))[:14]
    except Exception:
        pass

    import time as _t
    if (_t.time() - float(interactive_ts or 0.0)) < 20.0:
        return base

    try:
        model = str(db.get_meta("selected_jarvis_model", "") or "qwen2.5:7b")
        prompt = (
            f"List 5 short Google Maps / Justdial commercial search terms Indian buyers use for '{cat}' in {st or 'India'}. "
            'Return pure JSON object: {"terms": ["term1", "term2", "term3", "term4", "term5"]}'
        )
        async with httpx.AsyncClient(timeout=2.8) as client:
            r = await client.post(
                f"{OLLAMA_URL}/api/chat",
                json={
                    "model": model,
                    "stream": False,
                    "format": "json",
                    "keep_alive": "30m",
                    "options": {"temperature": 0.25, "num_predict": 120},
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
            if r.status_code == 200:
                raw = ((r.json() or {}).get("message") or {}).get("content") or "{}"
                terms = (json.loads(raw) or {}).get("terms") or []
                clean_terms = [str(t).strip()[:55] for t in terms if isinstance(t, str) and len(str(t).strip()) >= 3][:6]
                if clean_terms:
                    db.set_meta(cache_key, json.dumps(clean_terms, ensure_ascii=False))
                    return list(dict.fromkeys([*base, *clean_terms]))[:14]
    except Exception:
        pass
    return base


BRIDGE_JS_PATH = Path(__file__).resolve().parent / "engine_bridge.js"

SaveCheckpointFn = Callable[[List[Dict[str, Any]], Dict[str, Any], Optional[str]], Awaitable[None]]
EngineStatusFn = Callable[[Dict[str, Any]], Awaitable[None]]


async def _run_mock_engine(
    job: Dict[str, Any],
    checkpoint: Dict[str, Any],
    save_checkpoint_fn: SaveCheckpointFn,
    engine_status_fn: Optional[EngineStatusFn] = None,
    stop_event: Optional[asyncio.Event] = None,
    batch_size: int = 25,
    disabled_engines: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Deterministic multi-page mock mode for failover & 12-engine telemetry verification."""
    start_page = int(checkpoint.get("page") or 0)
    total_pages = int(os.getenv("MOCK_PAGES_PER_JOB", "4"))
    per_page = int(os.getenv("MOCK_LEADS_PER_PAGE", "25"))
    delay_sec = float(os.getenv("MOCK_PAGE_DELAY_SEC", "0.35"))
    mock_engines = ["gosom", "gmap_direct", "justdial_sulekha_osm", "serp_social"]
    disabled = {e.lower() for e in (disabled_engines or [])}

    buffer: List[Dict[str, Any]] = []
    current_ckpt = dict(checkpoint or {})
    job_seed = int(str(job.get("id") or "1")[:6], 16) % 90000

    for page in range(start_page, total_pages):
        if stop_event and stop_event.is_set():
            if buffer:
                await save_checkpoint_fn(buffer, current_ckpt, None)
                buffer.clear()
            return {"status": "interrupted", "checkpoint": current_ckpt}

        eng = mock_engines[page % len(mock_engines)]
        if engine_status_fn and eng not in disabled:
            await engine_status_fn({"engine": eng, "country": job["country"], "status": "ok", "leads": per_page, "ms": int(delay_sec * 1000)})

        await asyncio.sleep(delay_sec)
        for i in range(per_page):
            idx = page * per_page + i + 1
            uniq_num = 100000000 + job_seed * 1000 + idx
            buffer.append(
                {
                    "placeId": f"mock_{job['id']}_p{page}_i{i}",
                    "name": f"{job['category']} #{idx} ({job['zone']})",
                    "phone": f"+919{uniq_num:09d}",
                    "email": f"contact{idx}@demo-biz.in" if idx % 2 == 0 else "",
                    "website": f"https://demo-biz-{job_seed}.in" if idx % 2 == 0 else "",
                    "country": job["country"],
                    "state": job["state"],
                    "zone": job["zone"],
                    "category": job["category"],
                    "source_engine": eng,
                }
            )
            if len(buffer) >= batch_size:
                current_ckpt = {"stage_idx": page, "page": page + 1, "cursor": f"row_{idx}"}
                await save_checkpoint_fn(list(buffer), current_ckpt, None)
                buffer.clear()

        current_ckpt = {"stage_idx": page + 1, "page": page + 1, "cursor": f"page_{page + 1}_done"}
        if buffer:
            await save_checkpoint_fn(list(buffer), current_ckpt, None)
            buffer.clear()

    await save_checkpoint_fn([], {"stage_idx": total_pages, "page": total_pages, "stage": "completed"}, "completed")
    return {"status": "completed", "checkpoint": current_ckpt}


async def run_scraper_engine(
    job: Dict[str, Any],
    checkpoint: Dict[str, Any],
    save_checkpoint_fn: SaveCheckpointFn,
    stop_event: Optional[asyncio.Event] = None,
    hw_profile: Optional[Dict[str, Any]] = None,
    engine_status_fn: Optional[EngineStatusFn] = None,
    disabled_engines: Optional[List[str]] = None,
    db: Any = None,
    interactive_ts: float = 0.0,
) -> Dict[str, Any]:
    hw = hw_profile or {}
    batch_size = int(hw.get("batch_flush_size") or os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    mode = str(os.getenv("SCRAPER_BRIDGE_MODE", "real")).strip().lower()

    if mode == "mock":
        return await _run_mock_engine(
            job,
            checkpoint,
            save_checkpoint_fn,
            engine_status_fn=engine_status_fn,
            stop_event=stop_event,
            batch_size=batch_size,
            disabled_engines=disabled_engines,
        )

    syns = await _get_ai_assisted_synonyms(job, db=db, interactive_ts=interactive_ts)
    payload = {
        "job": job,
        "checkpoint": checkpoint or {},
        "concurrency": int(hw.get("engine_concurrency") or 10),
        "heapMb": int(hw.get("node_heap_mb") or 8192),
        "deviceClass": hw.get("device_class") or "desktop-pc",
        "disabledEngines": disabled_engines or [],
        "psychologySynonyms": syns,
        "minExpected": 35,
    }
    b64_payload = base64.b64encode(json.dumps(payload).encode("utf-8")).decode("ascii")
    heap_mb = int(hw.get("node_heap_mb") or 8192)
    child_env = os.environ.copy()
    child_env["LOCAL_TURBO_RAM"] = "1"
    child_env["LOCAL_TURBO_HEAP_MB"] = str(heap_mb)
    child_env["ENFORCE_LOCAL_QUOTA"] = "0"

    proc = await asyncio.create_subprocess_exec(
        "node",
        f"--max-old-space-size={heap_mb}",
        str(BRIDGE_JS_PATH),
        f"--job-b64={b64_payload}",
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        cwd=str(BRIDGE_JS_PATH.parent),
        env=child_env,
    )

    buffer: List[Dict[str, Any]] = []
    current_ckpt = dict(checkpoint or {"stage_idx": 0})
    aborted = False

    async def flush_now(mark_status: Optional[str] = None) -> None:
        nonlocal buffer
        if buffer or mark_status:
            chunk = list(buffer)
            buffer.clear()
            await save_checkpoint_fn(chunk, current_ckpt, mark_status)

    async def watch_stop() -> None:
        nonlocal aborted
        if not stop_event:
            return
        await stop_event.wait()
        aborted = True
        try:
            proc.terminate()
        except ProcessLookupError:
            pass

    stop_watcher = asyncio.create_task(watch_stop()) if stop_event else None
    try:
        assert proc.stdout is not None
        while True:
            raw_line = await proc.stdout.readline()
            if not raw_line:
                break
            line = raw_line.decode("utf-8", errors="ignore").strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue

            etype = ev.get("type")
            if etype == "lead" and isinstance(ev.get("lead"), dict):
                buffer.append(ev["lead"])
                if len(buffer) >= batch_size:
                    current_ckpt = {**current_ckpt, "last_flush_count": len(buffer)}
                    await flush_now(None)
            elif etype == "engine_status" and engine_status_fn:
                await engine_status_fn(ev)
            elif etype == "checkpoint" and isinstance(ev.get("checkpoint"), dict):
                current_ckpt = ev["checkpoint"]
                await flush_now(None)
            elif etype == "done":
                if isinstance(ev.get("checkpoint"), dict):
                    current_ckpt = ev["checkpoint"]
                if ev.get("aborted"):
                    aborted = True

        rc = await proc.wait()
        if aborted or (stop_event and stop_event.is_set()):
            await flush_now(None)
            return {"status": "interrupted", "checkpoint": current_ckpt}
        if rc != 0:
            err_msg = ""
            if proc.stderr:
                err_msg = (await proc.stderr.read()).decode("utf-8", errors="ignore")[-250:]
            await flush_now(None)
            raise RuntimeError(f"engine_bridge exited with code {rc}: {err_msg}")

        await flush_now("completed")
        return {"status": "completed", "checkpoint": current_ckpt}
    finally:
        if stop_watcher and not stop_watcher.done():
            stop_watcher.cancel()
        if proc.returncode is None:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
