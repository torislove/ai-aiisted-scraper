"""
windows-cluster/llm_monitor.py
LLM #1: Lightweight Cool Monitor & Scheduler via Local Ollama (:11434).
Uses qwen2.5:0.5b or qwen2.5:1.5b to inspect 12-engine health, temps, and India-first progress,
emitting strict JSON cooldown/routing directives with deterministic fallback if Ollama is asleep.
"""

from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional

import httpx

from db import ClusterDB


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")


class LocalMonitorLLM:
    def __init__(self, db: ClusterDB, node_id: int):
        self.db = db
        self.node_id = int(node_id)
        self.last_status: Dict[str, Any] = {
            "ollama_online": False,
            "model": os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b"),
            "last_summary": "Monitor initialized (deterministic + Ollama ready).",
            "last_run_at": 0.0,
            "mode": "initializing",
        }

    async def check_ollama(self, preferred_model: str) -> Optional[str]:
        try:
            async with httpx.AsyncClient(timeout=2.5) as client:
                r = await client.get(f"{OLLAMA_URL}/api/tags")
                if r.status_code != 200:
                    return None
                models = [str(m.get("name") or "") for m in r.json().get("models") or []]
                if not models:
                    return None
                # Prefer exact tiny model matching hardware, otherwise smallest qwen/gemma/llama
                for cand in (preferred_model, "qwen2.5:0.5b", "qwen2.5:1.5b", "llama3.2:1b", "gemma2:2b", "qwen2.5:7b"):
                    if cand and cand != "none" and any(m == cand or m.startswith(f"{cand}:") for m in models):
                        return next(m for m in models if m == cand or m.startswith(f"{cand}:"))
                return models[0]
        except Exception:
            return None

    def _deterministic_guard_rules(self, matrix: List[Dict[str, Any]], nodes: List[Dict[str, Any]]) -> Dict[str, Any]:
        cooldowns: List[Dict[str, Any]] = []
        notes: List[str] = []
        hot_nodes = [n["node_id"] for n in nodes if (n.get("hardware") or {}).get("thermal_throttled")]
        if hot_nodes:
            notes.append(f"Thermal cool-guard active on Node(s) {hot_nodes}")

        for row in matrix:
            if row.get("status") in ("failed", "rate_limited") and int(row.get("failures") or 0) >= 3 and float(row.get("cooldown_left_sec") or 0) <= 0:
                cooldowns.append(
                    {
                        "node_id": int(row["node_id"]),
                        "country": row["country"],
                        "engine": row["engine"],
                        "cooldown_sec": 180,
                        "reason": f"Auto-cooldown after {row['failures']} failures ({row.get('last_error', '')[:60]})",
                    }
                )
        summary = "; ".join(notes) if notes else f"Healthy: {sum(1 for n in nodes if n.get('online'))}/{len(nodes)} nodes active · India-first priority running."
        return {"summary": summary, "cooldowns": cooldowns}

    async def evaluate_cluster(self, nodes: List[Dict[str, Any]], summary: Dict[str, Any], hw: Dict[str, Any]) -> Dict[str, Any]:
        matrix = self.db.get_engine_matrix()
        det = self._deterministic_guard_rules(matrix, nodes)

        preferred = hw.get("llm_model") or os.getenv("OLLAMA_MONITOR_MODEL", "qwen2.5:1.5b")
        chosen_model = None if preferred == "none" or hw.get("thermal_throttled") else await self.check_ollama(preferred)

        final_summary = det["summary"]
        cooldowns = list(det["cooldowns"])
        mode = "deterministic_guard"

        if chosen_model and (matrix or nodes):
            compact_prompt = json.dumps(
                {
                    "task": "You are a concise cluster monitor. Report real health only. Return strict JSON: {\"summary\":\"short 1-line diagnosis\",\"cooldowns\":[]}. NEVER invent a temperature issue if thermal_status is COOL, and ONLY add a cooldown if failures >= 2.",
                    "nodes": [
                        {
                            "id": n.get("node_id"),
                            "class": (n.get("hardware") or {}).get("device_class"),
                            "gpu": (n.get("hardware") or {}).get("gpu_name"),
                            "thermal_status": "THROTTLED" if (n.get("hardware") or {}).get("thermal_throttled") else "COOL",
                            "temp_c": (n.get("hardware") or {}).get("gpu_temp_c") or "normal",
                            "cpu_pct": (n.get("hardware") or {}).get("cpu_pct"),
                            "online": n.get("online"),
                        }
                        for n in nodes[:12]
                    ],
                    "jobs": summary.get("jobs"),
                    "top_engines": matrix[:12],
                },
                ensure_ascii=False,
            )
            fail_lookup = {(int(m["node_id"]), m["country"], m["engine"]): int(m.get("failures") or 0) for m in matrix}
            try:
                async with httpx.AsyncClient(timeout=12.0) as client:
                    r = await client.post(
                        f"{OLLAMA_URL}/api/chat",
                        json={
                            "model": chosen_model,
                            "format": "json",
                            "stream": False,
                            "keep_alive": "30m",
                            "options": {"num_ctx": 2048, "temperature": 0.1, "num_predict": 180},
                            "messages": [{"role": "user", "content": compact_prompt}],
                        },
                    )
                    if r.status_code == 200:
                        raw_txt = r.json().get("message", {}).get("content", "{}")
                        parsed = json.loads(raw_txt)
                        if isinstance(parsed.get("summary"), str) and parsed["summary"].strip():
                            s_txt = parsed["summary"].strip()[:280]
                            if not ("temperature issue" in s_txt.lower() and not any((n.get("hardware") or {}).get("thermal_throttled") for n in nodes)):
                                final_summary = s_txt
                        if isinstance(parsed.get("cooldowns"), list):
                            for cd in parsed["cooldowns"][:5]:
                                if isinstance(cd, dict) and cd.get("engine") and cd.get("country"):
                                    key = (int(cd.get("node_id") or self.node_id), str(cd["country"]).upper(), str(cd["engine"]))
                                    if fail_lookup.get(key, 0) >= 2:
                                        cooldowns.append(
                                            {
                                                "node_id": key[0],
                                                "country": key[1],
                                                "engine": key[2],
                                                "cooldown_sec": min(600, max(30, float(cd.get("cooldown_sec") or 120))),
                                                "reason": str(cd.get("reason") or "LLM scheduler directive")[:160],
                                            }
                                        )
                        mode = f"ollama:{chosen_model}"
            except Exception:
                pass

        for cd in cooldowns:
            self.db.set_engine_cooldown(cd["node_id"], cd["country"], cd["engine"], cd["cooldown_sec"], cd["reason"])

        self.db.record_llm_event(self.node_id, "monitor", final_summary, {"mode": mode, "cooldowns": cooldowns})
        self.last_status = {
            "ollama_online": bool(chosen_model),
            "model": chosen_model or preferred,
            "last_summary": final_summary,
            "last_run_at": time.time(),
            "mode": mode,
        }
        return self.last_status
