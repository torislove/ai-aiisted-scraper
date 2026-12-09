"""
windows-cluster/jarvis_brain.py
J.A.R.V.I.S. Long-Context Multi-Turn AI Co-Pilot + Live Tool Dispatcher.
Reads persistent chat history, Skills context, SSD/HDD telemetry, District estimates,
12-engine health, and Vector DB semantic matches — answering via Voice & Text locally.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any, Awaitable, Callable, Dict, List, Optional

import httpx

from db import ClusterDB
from estimator import estimate_district_completeness
from llm_trainer import LocalVectorTrainer
from storage_tier import TieredStorageManager


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")


class JarvisBrain:
    def __init__(
        self,
        db: ClusterDB,
        trainer: LocalVectorTrainer,
        storage: TieredStorageManager,
        node_id: int,
    ):
        self.db = db
        self.trainer = trainer
        self.storage = storage
        self.node_id = int(node_id)

    def _detect_action_intent(self, text: str) -> Dict[str, Any]:
        low = str(text or "").lower()
        if any(k in low for k in ("work safe", "work-safe", "slow down main pc", "quiet mode")):
            return {"action": "tune_mode", "perf_mode": "work_safe"}
        if any(k in low for k in ("turbo", "full speed", "max ram", "full potential")):
            return {"action": "tune_mode", "perf_mode": "turbo"}
        if "balanced" in low and ("mode" in low or "switch" in low):
            return {"action": "tune_mode", "perf_mode": "balanced"}
        if any(k in low for k in ("discover", "missing categor", "new taxonom", "internet taxonom")):
            return {"action": "discover_taxonomies", "country": "IN"}
        if any(k in low for k in ("archive", "2 tb", "2tb", "hdd", "vault")):
            return {"action": "archive_vault"}
        if any(k in low for k in ("update all", "push update", "ota update", "update apps")):
            return {"action": "push_ota_update"}
        if any(k in low for k in ("retry failed", "retry err")):
            return {"action": "retry_failed"}
        if any(k in low for k in ("seed india", "start india", "seed all")):
            return {"action": "seed_india"}
        return {"action": "none"}

    async def chat(
        self,
        message: str,
        session_id: str,
        nodes_snapshot: List[Dict[str, Any]],
        hw: Dict[str, Any],
        action_runner: Optional[Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
    ) -> Dict[str, Any]:
        clean_msg = str(message or "").strip()
        if not clean_msg:
            return {"ok": False, "reply": "Awaiting command input."}

        self.db.append_jarvis_message("user", clean_msg, session_id=session_id)

        # 1. Execute safe tool intent if requested
        intent = self._detect_action_intent(clean_msg)
        action_result: Optional[Dict[str, Any]] = None
        if intent["action"] != "none" and action_runner is not None:
            try:
                action_result = await action_runner(intent)
            except Exception as exc:
                action_result = {"ok": False, "error": str(exc)}

        # 2. Gather grounded live telemetry + vector RAG hits + district completeness
        summary = self.db.get_summary()
        vec_matches = await self.trainer.semantic_search(clean_msg, top_k=6)
        dist_estimates = estimate_district_completeness(self.db)[:8]
        storage_st = self.storage.get_status()
        history = self.db.get_jarvis_history(session_id=session_id, limit=14)

        online_nodes = [
            f"Node #{n.get('node_id')} ({(n.get('hardware') or {}).get('device_class')}, GPU={(n.get('hardware') or {}).get('gpu_name')}, {n.get('status')})"
            for n in nodes_snapshot
        ]
        ctx_payload = {
            "cluster": {
                "total_leads": summary.get("total_leads", 0),
                "jobs": summary.get("jobs", {}),
                "countries": summary.get("countries", []),
                "nodes": online_nodes,
            },
            "storage": {
                "hot_dir": storage_st.get("hot_dir"),
                "cold_archive_dir": storage_st.get("cold_archive_dir"),
                "cold_media": storage_st.get("cold_media"),
                "drives": storage_st.get("drives"),
            },
            "district_estimates_top": dist_estimates,
            "vector_matches": [m.get("doc") for m in vec_matches],
            "action_executed": action_result,
        }

        model = hw.get("llm_model") or "qwen2.5:1.5b"
        reply = ""
        used_model = "jarvis_deterministic_core"

        if model and model != "none" and not hw.get("thermal_throttled"):
            messages = [
                {
                    "role": "system",
                    "content": (
                        "You are J.A.R.V.I.S., the local cyber-operations AI commanding a multi-PC scraping cluster. "
                        "Use ONLY numbers, node statuses, district estimates, and business leads from Context. "
                        "Keep responses crisp, structured, and executive-ready (suitable for voice readout)."
                    ),
                },
                *[{"role": m["role"], "content": m["content"][:500]} for m in history[:-1][-8:]],
                {
                    "role": "user",
                    "content": f"User: {clean_msg}\nLive Context JSON:\n{json.dumps(ctx_payload, ensure_ascii=False)}",
                },
            ]
            try:
                async with httpx.AsyncClient(timeout=18.0) as client:
                    r = await client.post(
                        f"{OLLAMA_URL}/api/chat",
                        json={
                            "model": model,
                            "stream": False,
                            "keep_alive": "3m",
                            "options": {"num_ctx": 4096, "temperature": 0.25, "num_predict": 260},
                            "messages": messages,
                        },
                    )
                    if r.status_code == 200:
                        reply = r.json().get("message", {}).get("content", "").strip()
                        used_model = f"ollama:{model}"
            except Exception:
                pass

        if not reply:
            jobs = summary.get("jobs") or {}
            lead_cnt = summary.get("total_leads") or 0
            online_cnt = sum(1 for n in nodes_snapshot if n.get("online"))
            parts = [
                f"Cluster status: {online_cnt}/{len(nodes_snapshot)} nodes online, {lead_cnt} verified leads stored ({jobs.get('completed', 0)}/{jobs.get('total', 0)} jobs complete)."
            ]
            if action_result:
                parts.append(f"Executed action '{intent['action']}': {json.dumps(action_result, ensure_ascii=False)[:180]}.")
            if dist_estimates:
                top_d = dist_estimates[0]
                parts.append(
                    f"Top district {top_d['district']} ({top_d['country']}): {top_d['actual_leads']} / ~{top_d['estimated_leads']} estimated ({top_d['completeness_pct']}% complete)."
                )
            if vec_matches:
                parts.append(f"Vector RAG found {len(vec_matches)} relevant businesses led by: {vec_matches[0].get('name', '')} ({vec_matches[0].get('zone', '')}).")
            reply = " ".join(parts)

        self.db.append_jarvis_message("assistant", reply, session_id=session_id, meta={"model": used_model, "action": intent["action"]})
        return {
            "ok": True,
            "model": used_model,
            "reply": reply,
            "action": intent["action"],
            "action_result": action_result,
            "matches": vec_matches,
            "history": self.db.get_jarvis_history(session_id=session_id, limit=20),
        }
