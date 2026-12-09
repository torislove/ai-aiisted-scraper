"""
windows-cluster/scraper_hook.py
Pluggable scraper execution hook implementing:
  run_scraper_engine(job, checkpoint, save_checkpoint_fn)
Flushes leads & checkpoint_json atomically to SQLite WAL every 25 records
(or more frequently under UPS/battery power-cut conditions).
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import subprocess
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional


BRIDGE_JS_PATH = Path(__file__).resolve().parent / "engine_bridge.js"

SaveCheckpointFn = Callable[[List[Dict[str, Any]], Dict[str, Any], Optional[str]], Awaitable[None]]


async def _run_mock_engine(
    job: Dict[str, Any],
    checkpoint: Dict[str, Any],
    save_checkpoint_fn: SaveCheckpointFn,
    stop_event: Optional[asyncio.Event] = None,
    batch_size: int = 25,
) -> Dict[str, Any]:
    """Deterministic multi-page mock mode for 4-node failover & resume verification tests."""
    start_page = int(checkpoint.get("page") or 0)
    total_pages = int(os.getenv("MOCK_PAGES_PER_JOB", "4"))
    per_page = int(os.getenv("MOCK_LEADS_PER_PAGE", "25"))
    delay_sec = float(os.getenv("MOCK_PAGE_DELAY_SEC", "0.35"))

    buffer: List[Dict[str, Any]] = []
    current_ckpt = dict(checkpoint or {})

    for page in range(start_page, total_pages):
        if stop_event and stop_event.is_set():
            if buffer:
                await save_checkpoint_fn(buffer, current_ckpt, None)
                buffer.clear()
            return {"status": "interrupted", "checkpoint": current_ckpt}

        await asyncio.sleep(delay_sec)
        job_seed = int(str(job.get("id") or "1")[:6], 16) % 90000
        for i in range(per_page):
            idx = page * per_page + i + 1
            uniq_num = 100000000 + job_seed * 1000 + idx
            buffer.append(
                {
                    "placeId": f"mock_{job['id']}_p{page}_i{i}",
                    "name": f"{job['category']} #{idx} ({job['zone']})",
                    "phone": f"+919{uniq_num:09d}",
                    "country": job["country"],
                    "state": job["state"],
                    "zone": job["zone"],
                    "category": job["category"],
                    "source_engine": "mock_engine",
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
) -> Dict[str, Any]:
    """
    Executes the existing scraper engines against `job`, resuming from `checkpoint`,
    calling `save_checkpoint_fn(leads_batch, checkpoint_dict, mark_status)` every 25 records.
    """
    hw = hw_profile or {}
    batch_size = int(hw.get("batch_flush_size") or os.getenv("CHECKPOINT_BATCH_SIZE", "25"))
    mode = str(os.getenv("SCRAPER_BRIDGE_MODE", "real")).strip().lower()

    if mode == "mock":
        return await _run_mock_engine(job, checkpoint, save_checkpoint_fn, stop_event=stop_event, batch_size=batch_size)

    payload = {
        "job": job,
        "checkpoint": checkpoint or {},
        "concurrency": int(hw.get("engine_concurrency") or 6),
    }
    b64_payload = base64.b64encode(json.dumps(payload).encode("utf-8")).decode("ascii")
    heap_mb = int(hw.get("node_heap_mb") or 4096)

    proc = await asyncio.create_subprocess_exec(
        "node",
        f"--max-old-space-size={heap_mb}",
        str(BRIDGE_JS_PATH),
        f"--job-b64={b64_payload}",
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        cwd=str(BRIDGE_JS_PATH.parent),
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
