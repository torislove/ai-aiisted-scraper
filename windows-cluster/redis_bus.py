"""
windows-cluster/redis_bus.py
Phase 6 Non-Blocking Redis Stream Pipeline (with seamless in-process fallback when REDIS_URL is unset/offline):
  - `publish_raw_leads()` -> pushes raw scraped dicts into `stream:raw_leads` (0ms LLM wait)
  - `consume_raw_batch()` -> consumer group batch reader (`10-15` / up to `100` rows)
  - `publish_live_lead()` -> pushes verified leads to `channel:live_leads` -> SSE UI stream
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from collections import deque
from typing import Any, Dict, List, Optional

try:
    import redis.asyncio as aioredis
except Exception:
    aioredis = None


STREAM_RAW_LEADS = "stream:raw_leads"
CHANNEL_LIVE_LEADS = "channel:live_leads"
CONSUMER_GROUP = "ai_sorter_group"


class HybridStreamBus:
    """Uses Redis Streams + Pub/Sub in Docker Cluster mode, falling back cleanly in local unit tests."""

    def __init__(self, redis_url: str = "") -> None:
        self.redis_url = str(redis_url or os.getenv("REDIS_URL", "")).strip()
        self._redis = None
        self._local_raw: deque[Dict[str, Any]] = deque(maxlen=50000)
        self._live_subscribers: set[asyncio.Queue] = set()
        self._recent_live: deque[Dict[str, Any]] = deque(maxlen=250)
        self.stats: Dict[str, Any] = {
            "mode": "local_memory",
            "raw_published": 0,
            "raw_consumed": 0,
            "live_emitted": 0,
        }

    async def connect(self) -> str:
        if self.redis_url and aioredis is not None:
            try:
                client = aioredis.from_url(self.redis_url, decode_responses=True)
                await client.ping()
                try:
                    await client.xgroup_create(STREAM_RAW_LEADS, CONSUMER_GROUP, id="0", mkstream=True)
                except Exception:
                    pass
                self._redis = client
                self.stats["mode"] = "redis_stream"
                return "redis_stream"
            except Exception:
                self._redis = None
        self.stats["mode"] = "local_memory"
        return "local_memory"

    async def publish_raw_leads(self, leads: List[Dict[str, Any]], meta: Optional[Dict[str, Any]] = None) -> int:
        if not leads:
            return 0
        m = meta or {}
        if self._redis is not None:
            try:
                pipe = self._redis.pipeline()
                for lead in leads:
                    payload = json.dumps({"lead": lead, "meta": m, "ts": time.time()}, ensure_ascii=False)
                    pipe.xadd(STREAM_RAW_LEADS, {"payload": payload}, maxlen=100_000, approximate=True)
                await pipe.execute()
                self.stats["raw_published"] += len(leads)
                return len(leads)
            except Exception:
                pass
        for lead in leads:
            self._local_raw.append({"lead": lead, "meta": m, "ts": time.time()})
        self.stats["raw_published"] += len(leads)
        return len(leads)

    async def consume_raw_batch(self, consumer_name: str = "sorter_1", count: int = 50) -> List[Dict[str, Any]]:
        n = max(1, min(200, int(count or 50)))
        if self._redis is not None:
            try:
                resp = await self._redis.xreadgroup(
                    CONSUMER_GROUP,
                    consumer_name,
                    {STREAM_RAW_LEADS: ">"},
                    count=n,
                    block=50,
                )
                out: List[Dict[str, Any]] = []
                ack_ids: List[str] = []
                for _stream_name, entries in resp or []:
                    for entry_id, fields in entries:
                        ack_ids.append(entry_id)
                        try:
                            out.append(json.loads(fields.get("payload") or "{}"))
                        except Exception:
                            continue
                if ack_ids:
                    await self._redis.xack(STREAM_RAW_LEADS, CONSUMER_GROUP, *ack_ids)
                self.stats["raw_consumed"] += len(out)
                return out
            except Exception:
                pass

        out_local: List[Dict[str, Any]] = []
        for _ in range(min(n, len(self._local_raw))):
            out_local.append(self._local_raw.popleft())
        self.stats["raw_consumed"] += len(out_local)
        return out_local

    async def publish_live_lead(self, lead_event: Dict[str, Any]) -> None:
        self._recent_live.append(lead_event)
        self.stats["live_emitted"] += 1
        for q in list(self._live_subscribers):
            try:
                q.put_nowait(lead_event)
            except Exception:
                pass
        if self._redis is not None:
            try:
                await self._redis.publish(CHANNEL_LIVE_LEADS, json.dumps(lead_event, ensure_ascii=False))
            except Exception:
                pass

    def subscribe_live(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=400)
        self._live_subscribers.add(q)
        return q

    def unsubscribe_live(self, q: asyncio.Queue) -> None:
        self._live_subscribers.discard(q)

    def recent_live_leads(self, limit: int = 100) -> List[Dict[str, Any]]:
        return list(self._recent_live)[-max(1, int(limit or 100)) :]
