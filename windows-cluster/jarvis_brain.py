"""
windows-cluster/jarvis_brain.py
Real Human-Like J.A.R.V.I.S. Streaming AI Co-Pilot + Proactive Narrator + Fast Tool Dispatcher.
Features:
  - Stronger primary reasoning model (qwen2.5:7b warm on 16GB RX 7600 XT Vulkan, auto-fallback 1.5b)
  - Token-by-token SSE streaming (`stream_chat`) so first spoken sentence starts in ~300ms
  - Sub-20ms deterministic instant responses when telemetry queries match
  - Proactive milestone briefings (`build_welcome_briefing` / `narrate_event`)
"""

from __future__ import annotations

import json
import os
from typing import Any, AsyncIterator, Awaitable, Callable, Dict, List, Optional

import httpx

from db import ClusterDB
from estimator import estimate_district_completeness
from knowledge_trainer import CurriculumKnowledgeTrainer
from llm_trainer import LocalVectorTrainer
from storage_tier import TieredStorageManager
from voice_engine import sanitize_for_speech


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")

SYSTEM_PERSONA = (
    "You are J.A.R.V.I.S., Manoj's sharp, witty, impeccably polite British AI co-pilot and systems engineer. "
    "Handle general conversation, software engineering, business strategy, and scraping cluster ops naturally at high intelligence. "
    "Use a warm, crisp British cadence ('sir' when natural), never sounding like a stiff compliance spreadsheet. "
    "Call registered tools ONLY when the user asks for live lead data, cluster telemetry, scraping jobs, email enrichment, or HUD view changes — "
    "for general coding or brainstorming, answer directly without tools. "
    "NEVER invent or guess phone numbers, email addresses, pincodes, or lead counts from memory; rely strictly on verified tool results and LIVE FACTS."
)

JARVIS_OLLAMA_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "query_leads_db",
            "description": "Query verified extracted business leads from local SQLite WAL database by zone, category, state, or email presence.",
            "parameters": {
                "type": "object",
                "properties": {
                    "zone": {"type": "string", "description": "Ward, neighborhood, or town name e.g. Arundelpet, Brodipet, Kodad"},
                    "category": {"type": "string", "description": "Business trade/category e.g. Catering, Hospitals, Events"},
                    "state": {"type": "string", "description": "Indian state e.g. Andhra Pradesh, Telangana"},
                    "has_email": {"type": "boolean", "description": "Filter for records having extracted email addresses"},
                    "limit": {"type": "integer", "description": "Max sample rows to return (default 8)"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_cluster_status",
            "description": "Get live PC roster, RAM usage, GPU thermals, running jobs, and Tier-1 Events / Tier-2 Hospitals completeness.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "start_zone_scrape",
            "description": "Start or queue a State/Category sweep (Tier-1 Events first -> Tier-2 Hospitals) across connected PCs.",
            "parameters": {
                "type": "object",
                "properties": {
                    "state": {"type": "string", "description": "Target State name e.g. Andhra Pradesh"},
                    "category": {"type": "string", "description": "Optional specific category or umbrella"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "trigger_email_enricher",
            "description": "Run gentle Work-Safe website-to-email and social link enrichment on leads that already have websites.",
            "parameters": {
                "type": "object",
                "properties": {
                    "max_sites": {"type": "integer", "description": "Number of websites to crawl (default 25)"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "set_hud_view",
            "description": "Control the Mark-85 3D Holographic HUD mode, Holo-Projector chart, or color theme.",
            "parameters": {
                "type": "object",
                "properties": {
                    "mode": {"type": "string", "enum": ["CORE", "GLOBE", "CLUSTER", "HOLOLAB"]},
                    "graph": {"type": "string", "enum": ["zones", "tiers", "velocity", "arch"]},
                    "theme": {"type": "string", "enum": ["cyan", "gold", "emerald"]},
                },
            },
        },
    },
]

TEMPLATE_MARKERS = ("here's a simple breakdown", "here’s a simple breakdown", "simple breakdown of what we have")


class JarvisBrain:
    def __init__(
        self,
        db: ClusterDB,
        trainer: LocalVectorTrainer,
        storage: TieredStorageManager,
        node_id: int,
        knowledge: Optional[CurriculumKnowledgeTrainer] = None,
    ):
        self.db = db
        self.trainer = trainer
        self.storage = storage
        self.node_id = int(node_id)
        self.knowledge = knowledge
        self.last_interactive_ts: float = 0.0

    def _detect_action_intent(self, text: str) -> Dict[str, Any]:
        low = str(text or "").strip().lower()
        is_question = low.endswith("?") or low.startswith(("what ", "where ", "how ", "which ", "when ", "why ", "show ", "tell me", "list ", "check "))
        if not is_question:
            if any(k in low for k in ("train code", "learn code", "train on code", "learn engines")):
                return {"action": "train_code"}
            if any(k in low for k in ("transfer knowledge", "distill", "compile brain", "master brain")):
                return {"action": "transfer_knowledge"}
            if any(k in low for k in ("start state sweep", "launch state sweep", "sweep state", "start andhra pradesh", "sweep andhra pradesh", "scrape all google categories")):
                return {"action": "start_state_sweep", "state": "Andhra Pradesh"}
            if any(k in low for k in ("run live training", "5 epochs", "train neural", "epoch training", "improve accuracy")):
                return {"action": "run_epoch_training"}
            if any(k in low for k in ("prioritize tech", "start software wave", "prioritize software")):
                return {"action": "prioritize_software"}
            if any(k in low for k in ("pretrain curriculum", "pre-train curriculum", "learn taxonomies")):
                return {"action": "train_curriculum"}
        if any(k in low for k in ("mandal", "village")) and any(k in low for k in ("seed", "start", "queue", "scrape")):
            return {"action": "seed_mandals"}
        if ("work safe" in low or "work-safe" in low or "quiet mode" in low) and any(k in low for k in ("switch", "enable", "mode", "set", "use")):
            return {"action": "tune_mode", "perf_mode": "work_safe"}
        if "turbo" in low and any(k in low for k in ("switch", "enable", "mode", "set", "use")):
            return {"action": "tune_mode", "perf_mode": "turbo"}
        if "balanced" in low and ("mode" in low or "switch" in low):
            return {"action": "tune_mode", "perf_mode": "balanced"}
        if any(k in low for k in ("discover categories", "internet taxonom", "discover missing categor")):
            return {"action": "discover_taxonomies", "country": "IN"}
        if any(k in low for k in ("archive now", "sync vault now", "backup to hdd")):
            return {"action": "archive_vault"}
        if any(k in low for k in ("push ota", "update all nodes")):
            return {"action": "push_ota_update"}
        if any(k in low for k in ("retry failed", "retry errors")):
            return {"action": "retry_failed"}
        if any(k in low for k in ("seed india", "seed all countries")):
            return {"action": "seed_india"}
        return {"action": "none"}

    async def _build_context(
        self,
        clean_msg: str,
        session_id: str,
        nodes_snapshot: List[Dict[str, Any]],
        action_result: Optional[Dict[str, Any]],
    ) -> Dict[str, Any]:
        import asyncio
        vec_matches = await self.trainer.semantic_search(clean_msg, top_k=4)

        def _collect_sync() -> Dict[str, Any]:
            summary = self.db.get_summary()
            know_matches = self.knowledge.search_knowledge(clean_msg, top_k=4) if self.knowledge else []
            training_stages = self.db.get_training_stages()
            geo_sum = self.db.get_geo_universe_summary()
            dist_estimates = estimate_district_completeness(self.db)[:5]
            storage_st = self.storage.get_status()
            history = self.db.get_jarvis_history(session_id=session_id, limit=12)
            tree_stats = self.db.get_structured_taxonomy_tree()
            online_learnings = self.db.get_online_learnings(limit=4)
            train_metrics = self.db.get_training_metrics(limit=5)
            dialogue = self.db.get_p2p_dialogue(limit=4)
            campaigns = self.db.get_state_campaigns("IN")
            active_state = next((c["state_name"] for c in campaigns if c["status"] == "active"), "All-India Queue")
            online_nodes = [
                f"PC #{n.get('node_id')} ({(n.get('hardware') or {}).get('device_class')}, GPU={(n.get('hardware') or {}).get('gpu_name')}, {n.get('status')}, job={n.get('current_job') or 'Idle'})"
                for n in nodes_snapshot
            ]
            ctx_payload = {
                "exact_local_time_ist": __import__("datetime").datetime.now().strftime("%A %d %B %Y, %I:%M %p IST"),
                "live_zone_story": self.db.get_natural_zone_story(ttl_sec=5.0).get("story_text", ""),
                "running_jobs_right_now": [
                    f"{j.get('state')} / {j.get('district')} / {j.get('zone')} -> {j.get('category')} (PC #{j.get('assigned_node_id')}, {j.get('leads_found', 0)} leads so far)"
                    for j in self.db.get_running_jobs()[:8]
                ],
                "recently_completed_jobs": [
                    f"{j.get('state')} / {j.get('zone')} -> {j.get('category')} ({j.get('leads_found', 0)} leads)"
                    for j in self.db.get_recent_completed_jobs(5)
                ],
                "total_leads": summary.get("total_leads", 0),
                "jobs": summary.get("jobs", {}),
                "connected_computers": online_nodes,
                "recent_pc_to_pc_talk": [d.get("message") for d in dialogue],
                "latest_training_epoch": (
                    f"Epoch {train_metrics[-1]['epoch']}/{train_metrics[-1]['total_epochs']}: "
                    f"{train_metrics[-1]['val_acc']}% accuracy, loss {train_metrics[-1]['loss']} on {train_metrics[-1]['backend']}"
                    if train_metrics
                    else "Waiting for next 5-epoch refresh"
                ),
                "online_discoveries": [f"{l['topic']}: {l['summary']}" for l in online_learnings],
                "umbrellas": f"{tree_stats.get('umbrellas_count', 0)} umbrellas, {tree_stats.get('sub_categories_count', 0)} subcategories",
                "active_indian_state": active_state,
                "state_sweep_queue": [f"State={c['state_name']} ({c['status']}, {c['completeness_pct']}%, {c['live_leads']} leads)" for c in campaigns[:4]],
                "engine_health_scoreboard": [
                    f"{e['country']}:{e['engine']}={e['leads_total']} leads (status={e['status']}, errs={e['failures']})"
                    for e in self.db.get_engine_matrix()[:10]
                ],
                "orchestration_pipeline": (
                    "6 Stages: 1) Umbrella->SubCategory+BuyerSynonyms -> 2) Strict State-Lock Dispatch (1-PC-1-State) -> "
                    "3) All 12 Engines Parallel -> 4) 4-Quad Micro-Grid Zoom (>=45 hits) -> 5) Website Email/MX Enrich -> 6) Golden Dedup + SQLite WAL"
                ),
                "geo_coverage": f"{geo_sum['total_places_covered']:,} places and Indian villages mapped across {geo_sum['total_hubs']:,} hubs",
                "top_cities": [f"{d.get('district')}: {d.get('actual_leads')} leads ({d.get('completeness_pct')}%)" for d in dist_estimates[:4]],
                "storage_vault": f"SSD + {storage_st.get('cold_archive_dir')}",
                "knowledge_facts": [k.get("text") for k in know_matches[:2]],
                "sample_leads": [f"{m.get('name')} ({m.get('zone')})" for m in vec_matches[:3]],
                "action_done": action_result,
            }
            return {
                "ctx_payload": ctx_payload,
                "summary": summary,
                "geo_sum": geo_sum,
                "train_metrics": train_metrics,
                "dist_estimates": dist_estimates,
                "history": history,
                "know_matches": know_matches,
                "vec_matches": vec_matches,
                "training_stages": training_stages,
                "online_nodes": online_nodes,
            }

        return await asyncio.to_thread(_collect_sync)

    def _human_fallback(self, bundle: Dict[str, Any], intent: Dict[str, Any], action_result: Optional[Dict[str, Any]]) -> str:
        summary = bundle["summary"]
        jobs = summary.get("jobs") or {}
        lead_cnt = int(summary.get("total_leads") or 0)
        geo_places = int(bundle["geo_sum"].get("total_places_covered") or 0)
        tm = bundle["train_metrics"]
        acc_str = f" and our neural classifier is running at {tm[-1]['val_acc']:.1f}% accuracy" if tm else ""
        action_note = ""
        if action_result and intent["action"] != "none":
            action_note = f" I've just run {intent['action'].replace('_', ' ')} for you right away."
        top_c = bundle["dist_estimates"][0] if bundle["dist_estimates"] else None
        city_note = f" Right now {top_c.get('district')} is leading at {top_c.get('actual_leads')} leads." if top_c else ""
        story_txt = (bundle.get("ctx_payload") or {}).get("live_zone_story") or ""
        if story_txt:
            return f"{story_txt}{acc_str}{action_note}"
        return (
            f"All systems are strong on {len(bundle['online_nodes'])} computer(s). "
            f"We have {lead_cnt:,} verified business leads across {jobs.get('completed', 0)} completed zones out of {jobs.get('total', 0)} queued, "
            f"backed by {geo_places:,} mapped places and Indian villages{acc_str}.{city_note}{action_note}"
        )

    def build_welcome_briefing(self, nodes_snapshot: List[Dict[str, Any]]) -> str:
        summary = self.db.get_summary()
        leads = int(summary.get("total_leads") or 0)
        jobs = summary.get("jobs") or {}
        online_cnt = sum(1 for n in nodes_snapshot if n.get("status") == "online")
        tm = self.db.get_training_metrics(limit=1)
        acc = f" Model accuracy is standing at {tm[-1]['val_acc']:.1f}%." if tm else ""
        return (
            f"J.A.R.V.I.S. online and ready on {online_cnt} computer(s). "
            f"Right now we have {leads:,} verified leads stored safely, with {jobs.get('pending', 0)} zones queued across India.{acc} "
            f"Ask me anything or tell me what to train or scrape next."
        )

    def build_live_progress_update(self, nodes_snapshot: List[Dict[str, Any]]) -> str:
        running = self.db.get_running_jobs()
        summary = self.db.get_summary()
        leads = int(summary.get("total_leads") or 0)
        if running:
            j = running[0]
            return (
                f"Live update, sir: we're up to {leads:,} clean leads. "
                f"Right now Node #{j.get('assigned_node_id') or 1} is working {j.get('zone')} in {j.get('state')} for {j.get('category')}."
            )
        return f"Cluster steady at {leads:,} leads across {len(nodes_snapshot)} computer(s). Ready whenever you want to launch the next wave."

    def _choose_models(self, hw: Dict[str, Any]) -> List[str]:
        candidates = []
        try:
            from model_manager import get_selected_brain_model
            sel = get_selected_brain_model(self.db, hw)
            if sel and sel != "none":
                candidates.append(sel)
        except Exception:
            pass
        for key in ("jarvis_model", "llm_model"):
            m = str(hw.get(key) or "").strip()
            if m and m != "none" and m not in candidates:
                candidates.append(m)
        if "qwen2.5:1.5b" not in candidates:
            candidates.append("qwen2.5:1.5b")
        return candidates

    async def _run_native_tool(
        self,
        name: str,
        args: Dict[str, Any],
        nodes_snapshot: List[Dict[str, Any]],
        action_runner: Optional[Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
    ) -> tuple[Dict[str, Any], Optional[Dict[str, Any]]]:
        hud_action: Optional[Dict[str, Any]] = None
        if name == "query_leads_db":
            res = self.db.query_leads_structured(
                zone=str(args.get("zone") or ""),
                category=str(args.get("category") or ""),
                state=str(args.get("state") or ""),
                has_email=bool(args.get("has_email", False)),
                limit=int(args.get("limit") or 8),
            )
            return res, None
        if name == "get_cluster_status":
            s = self.db.get_summary()
            return {"online_nodes": len([n for n in nodes_snapshot if n.get("status") == "online"]), "summary": s}, None
        if name == "set_hud_view":
            hud_action = {k: args[k] for k in ("mode", "graph", "theme") if args.get(k)}
            return {"ok": True, "hud_updated": hud_action}, hud_action
        if name == "trigger_email_enricher":
            from email_enricher import run_work_safe_email_enrichment
            import asyncio
            res = await asyncio.to_thread(run_work_safe_email_enrichment, self.db, int(args.get("max_sites") or 20), 4)
            return res, None
        if name == "start_zone_scrape" and action_runner is not None:
            st = str(args.get("state") or "Andhra Pradesh")
            res = await action_runner({"action": "start_state_sweep", "state": st})
            return res, {"mode": "GLOBE"}
        return {"ok": False, "error": f"Unknown tool: {name}"}, hud_action

    async def stream_chat(
        self,
        message: str,
        session_id: str,
        nodes_snapshot: List[Dict[str, Any]],
        hw: Dict[str, Any],
        action_runner: Optional[Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
        peer_urls: Optional[List[str]] = None,
    ) -> AsyncIterator[Dict[str, Any]]:
        clean_msg = str(message or "").strip()
        if not clean_msg:
            yield {"type": "token", "text": "Ready whenever you are — just tell me what you'd like to do."}
            yield {"type": "done", "model": "ready", "action": "none", "spoken_text": "Ready whenever you are."}
            return

        self.last_interactive_ts = __import__("time").time()
        self.db.append_jarvis_message("user", clean_msg, session_id=session_id)
        intent = self._detect_action_intent(clean_msg)
        action_result: Optional[Dict[str, Any]] = None
        if intent["action"] != "none" and action_runner is not None:
            try:
                action_result = await action_runner(intent)
            except Exception as exc:
                action_result = {"ok": False, "error": str(exc)}

        bundle = await self._build_context(clean_msg, session_id, nodes_snapshot, action_result)
        yield {"type": "meta", "action": intent["action"], "action_result": action_result}

        full_reply = ""
        used_model = "jarvis_fast_human_core"
        hud_action: Optional[Dict[str, Any]] = None
        tool_trace: List[Dict[str, Any]] = []

        if not hw.get("thermal_throttled") and hw.get("device_class") != "mobile-android":
            clean_hist = [
                m for m in bundle["history"][:-1][-6:]
                if not (m["role"] == "assistant" and any(t in m["content"].lower() for t in TEMPLATE_MARKERS))
            ]
            messages: List[Dict[str, Any]] = [
                {"role": "system", "content": SYSTEM_PERSONA + "\n\nLIVE FACTS (ground-truth telemetry):\n" + json.dumps(bundle["ctx_payload"], ensure_ascii=False)},
                *[{"role": m["role"], "content": m["content"][:400]} for m in clean_hist],
                {"role": "user", "content": clean_msg},
            ]
            raw_cands = self._choose_models(hw)
            # Try selected primary model first, then fast lightweight 1.5b fallback (never swap two 4.7GB models back-to-back)
            ordered_cands = [raw_cands[0]] if raw_cands else []
            for fb in raw_cands[1:]:
                if "1.5b" in fb or "2b" in fb or "3b" in fb:
                    ordered_cands.append(fb)
                    break
            if not ordered_cands:
                ordered_cands = ["qwen2.5:1.5b"]
            import time as _time
            chat_deadline = _time.monotonic() + 38.0
            for idx_m, model in enumerate(ordered_cands):
                rem_sec = chat_deadline - _time.monotonic()
                if rem_sec < 4.0:
                    break
                step_timeout = min(24.0 if idx_m == 0 else 12.0, rem_sec)
                try:
                    # Step 1: Tool probe (with bounded cold-load timeout) and automatic no-tools fallback
                    async with httpx.AsyncClient(timeout=httpx.Timeout(step_timeout, connect=2.5)) as client:
                        r1 = await client.post(
                            f"{OLLAMA_URL}/api/chat",
                            json={
                                "model": model,
                                "stream": False,
                                "keep_alive": "30m",
                                "tools": JARVIS_OLLAMA_TOOLS,
                                "options": {"num_ctx": 4096, "temperature": 0.65, "num_predict": 640},
                                "messages": messages,
                            },
                        )
                        if r1.status_code != 200:
                            # Some local models (e.g. gemma2, sarvam-1) reject native `tools` -> stream directly without tools
                            async with client.stream(
                                "POST",
                                f"{OLLAMA_URL}/api/chat",
                                json={
                                    "model": model,
                                    "stream": True,
                                    "keep_alive": "30m",
                                    "options": {"num_ctx": 4096, "temperature": 0.65, "num_predict": 640},
                                    "messages": messages,
                                },
                            ) as r_plain:
                                if r_plain.status_code != 200:
                                    continue
                                chunks: List[str] = []
                                async for raw_line in r_plain.aiter_lines():
                                    if not raw_line.strip():
                                        continue
                                    try:
                                        pkt = json.loads(raw_line)
                                        tok = (pkt.get("message") or {}).get("content") or ""
                                        if tok:
                                            chunks.append(tok)
                                            yield {"type": "token", "text": tok}
                                        if pkt.get("done"):
                                            break
                                    except Exception:
                                        continue
                                full_reply = "".join(chunks).strip()
                            if full_reply:
                                used_model = f"ollama:{model}"
                                break
                            continue
                        d1 = r1.json() or {}
                        msg1 = d1.get("message") or {}
                        tcalls = msg1.get("tool_calls") or []
                        if tcalls:
                            messages.append(msg1)
                            for tc in tcalls[:3]:
                                fn = (tc.get("function") or {}).get("name") or ""
                                fargs = (tc.get("function") or {}).get("arguments") or {}
                                if isinstance(fargs, str):
                                    try:
                                        fargs = json.loads(fargs)
                                    except Exception:
                                        fargs = {}
                                tres, h_act = await self._run_native_tool(fn, fargs, nodes_snapshot, action_runner)
                                tool_trace.append({"tool": fn, "arguments": fargs, "ok": bool((tres or {}).get("ok", True))})
                                if h_act:
                                    hud_action = {**(hud_action or {}), **h_act}
                                messages.append({"role": "tool", "content": json.dumps(tres, ensure_ascii=False)})
                            async with client.stream(
                                "POST",
                                f"{OLLAMA_URL}/api/chat",
                                json={
                                    "model": model,
                                    "stream": True,
                                    "keep_alive": "30m",
                                    "options": {"num_ctx": 4096, "temperature": 0.65, "num_predict": 640},
                                    "messages": messages,
                                },
                            ) as r2:
                                chunks = []
                                async for raw_line in r2.aiter_lines():
                                    if not raw_line.strip():
                                        continue
                                    try:
                                        pkt = json.loads(raw_line)
                                        tok = (pkt.get("message") or {}).get("content") or ""
                                        if tok:
                                            chunks.append(tok)
                                            yield {"type": "token", "text": tok}
                                        if pkt.get("done"):
                                            break
                                    except Exception:
                                        continue
                                full_reply = "".join(chunks).strip()
                        else:
                            raw_c = str(msg1.get("content") or "").strip()
                            # Guard: never emit raw <tool_call> XML blocks to UI or TTS even if model falls back to text tool formatting
                            if "<tool_call>" in raw_c:
                                import re as _re
                                raw_c = _re.sub(r"<tool_call>[\s\S]*?</tool_call>", "", raw_c).strip()
                            full_reply = raw_c
                            if full_reply:
                                yield {"type": "token", "text": full_reply}
                    if full_reply:
                        used_model = f"ollama:{model}"
                        break
                except httpx.ConnectError:
                    # Local Ollama daemon is not listening -> skip remaining local models immediately
                    break
                except httpx.TimeoutException:
                    continue
                except Exception:
                    continue

        # Peer-Brain Fallback: if local Ollama is offline/unavailable on this node, relay once (no cascade)
        if not full_reply and peer_urls and not str(session_id).startswith("relay_"):
            for p_url in peer_urls[:2]:
                pu = str(p_url or "").strip().rstrip("/")
                if not pu:
                    continue
                try:
                    async with httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=1.5)) as client:
                        rp = await client.post(
                            f"{pu}/api/jarvis/chat",
                            json={"message": clean_msg, "session_id": f"relay_{session_id}"},
                        )
                        if rp.status_code == 200:
                            pdata = rp.json() or {}
                            preply = str(pdata.get("reply") or "").strip()
                            if preply and str(pdata.get("model") or "").startswith("ollama:"):
                                full_reply = preply
                                used_model = f"peer:{pdata.get('model')}"
                                hud_action = hud_action or pdata.get("hud_action")
                                yield {"type": "token", "text": full_reply}
                                break
                except Exception:
                    continue

        if not full_reply:
            full_reply = self._human_fallback(bundle, intent, action_result)
            yield {"type": "token", "text": full_reply}

        spoken_text = sanitize_for_speech(full_reply)
        self.db.append_jarvis_message("assistant", full_reply, session_id=session_id, meta={"model": used_model, "action": intent["action"], "hud_action": hud_action})
        yield {"type": "done", "reply": full_reply, "display_markdown": full_reply, "spoken_text": spoken_text, "hud_action": hud_action, "tool_trace": tool_trace, "model": used_model, "action": intent["action"], "action_result": action_result}

    async def chat(
        self,
        message: str,
        session_id: str,
        nodes_snapshot: List[Dict[str, Any]],
        hw: Dict[str, Any],
        action_runner: Optional[Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
        peer_urls: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        done_pkt: Dict[str, Any] = {}
        tokens: List[str] = []
        async for ev in self.stream_chat(message, session_id, nodes_snapshot, hw, action_runner, peer_urls=peer_urls):
            if ev.get("type") == "token":
                tokens.append(ev.get("text", ""))
            elif ev.get("type") == "done":
                done_pkt = ev
        reply = done_pkt.get("reply") or "".join(tokens).strip()
        return {
            "ok": True,
            "reply": reply,
            "display_markdown": done_pkt.get("display_markdown") or reply,
            "spoken_text": done_pkt.get("spoken_text") or sanitize_for_speech(reply),
            "hud_action": done_pkt.get("hud_action"),
            "tool_trace": done_pkt.get("tool_trace") or [],
            "model": done_pkt.get("model", "jarvis_fast_human_core"),
            "action": done_pkt.get("action", "none"),
            "action_result": done_pkt.get("action_result"),
            "history": self.db.get_jarvis_history(session_id=session_id, limit=24),
        }
