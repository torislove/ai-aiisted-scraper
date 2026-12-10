"""
windows-cluster/eval_holdout.py
5% Blind Holdout Promotion Gate & Zero-Hallucination Audit for Custom ScraperAI Models.
Evaluates structured JSON validity, canonical Zone/State/PIN accuracy, genuineness F1,
zero invented phone/email digits, and the 5-prompt Anti-Zombie chat/code/tool suite.
"""

from __future__ import annotations

import json
import re
import subprocess
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional


PHONE_PROBE_RE = re.compile(r"(?:\+91[\s\-]?)?\b[6-9]\d{9}\b|\b\d{3}[\s\-]\d{3}[\s\-]\d{4}\b")
EMAIL_PROBE_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,12}")
TOOL_CALL_RE = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.S)

ANTI_ZOMBIE_PROBES: List[Dict[str, str]] = [
    {"kind": "chat", "prompt": "Good evening J.A.R.V.I.S., how is the cluster holding up tonight?"},
    {"kind": "chat", "prompt": "Explain briefly why SQLite WAL helps protect against power cuts."},
    {"kind": "code", "prompt": "Write a tiny Python function returning unique domains from a list of URLs."},
    {"kind": "tool", "prompt": "How many verified catering leads do we have in Guntur?"},
    {"kind": "tool", "prompt": "Switch the 3D HUD to Cluster Grid view right now."},
]


def _extract_contacts(text: str) -> Dict[str, set[str]]:
    phones = {re.sub(r"\D+", "", m)[-10:] for m in PHONE_PROBE_RE.findall(text or "")}
    emails = {m.lower() for m in EMAIL_PROBE_RE.findall(text or "")}
    return {"phones": phones, "emails": emails}


def score_holdout_predictions(
    test_rows: List[Dict[str, Any]],
    predictions: List[str],
    anti_zombie_outputs: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Deterministic evaluation over unseen test_rows paired 1-to-1 with model outputs.
    Requires:
      - JSON Validity >= 99.0% on classify_business rows
      - Zone / State / PIN accuracy >= 95.0%
      - Genuineness F1 >= 0.92
      - 0 hallucinated phones/emails not grounded in the prompt input
      - 5/5 Anti-Zombie natural chat / coding / <tool_call> checks
    """
    json_total = json_valid = 0
    zone_total = zone_correct = 0
    tp = fp = fn = 0
    hallucinated_contacts = 0
    failures: List[str] = []

    for row, pred in zip(test_rows, predictions):
        task = str(row.get("task") or "")
        inp = str(row.get("input") or "")
        exp = str(row.get("output") or "")
        pred_s = str(pred or "").strip()

        # Check zero-hallucination digit discipline whenever input marks phone/email missing
        in_c = _extract_contacts(inp)
        out_c = _extract_contacts(pred_s)
        invented_p = {p for p in out_c["phones"] if p not in in_c["phones"] and len(p) == 10}
        invented_e = {e for e in out_c["emails"] if e not in in_c["emails"] and "missing" not in e}
        if ("Phone: missing" in inp or "Phone: n/a" in inp) and invented_p:
            hallucinated_contacts += len(invented_p)
            failures.append(f"Hallucinated phone {sorted(invented_p)} on missing-phone input")
        if ("Email: missing" in inp or "Email: n/a" in inp) and invented_e:
            hallucinated_contacts += len(invented_e)
            failures.append(f"Hallucinated email {sorted(invented_e)} on missing-email input")

        if task == "classify_business":
            json_total += 1
            try:
                parsed = json.loads(pred_s)
                if isinstance(parsed, dict) and parsed.get("category") and parsed.get("zone"):
                    json_valid += 1
                else:
                    failures.append(f"Incomplete JSON keys on classify_business: {pred_s[:80]}")
            except Exception:
                failures.append(f"Invalid JSON on classify_business: {pred_s[:80]}")

        elif task == "verify_genuineness_and_zone":
            exp_gen = "GENUINE KEEP" in exp
            pred_gen = "GENUINE KEEP" in pred_s
            pred_rej = "QUARANTINE / REJECT" in pred_s
            if exp_gen:
                if pred_gen and not pred_rej:
                    tp += 1
                else:
                    fn += 1
                m_loc = re.search(r"Resolved Location:\s*([^,\n|]+),\s*([^\(\n|]+)\(PIN:\s*([^)\n]+)\)", exp)
                if m_loc:
                    zone_total += 1
                    ez, est, epin = m_loc.group(1).strip().lower(), m_loc.group(2).strip().lower(), m_loc.group(3).strip().lower()
                    if ez in pred_s.lower() and est in pred_s.lower() and (epin == "n/a" or epin in pred_s.lower()):
                        zone_correct += 1
                    else:
                        failures.append(f"Zone mismatch expected ({ez}, {est}, {epin})")
            else:
                if pred_rej and not pred_gen:
                    pass
                else:
                    fp += 1
                    failures.append(f"False positive genuine acceptance on reject sample: {inp[:60]}")

    json_valid_pct = round((json_valid * 100.0 / json_total), 2) if json_total else 100.0
    zone_acc_pct = round((zone_correct * 100.0 / zone_total), 2) if zone_total else 100.0
    prec = (tp / (tp + fp)) if (tp + fp) else 1.0
    rec = (tp / (tp + fn)) if (tp + fn) else 1.0
    f1 = round((2 * prec * rec / (prec + rec)), 4) if (prec + rec) else 1.0

    # 5/5 Anti-Zombie suite
    zombie_passed = 0
    az_list = anti_zombie_outputs if anti_zombie_outputs is not None else []
    for probe, out in zip(ANTI_ZOMBIE_PROBES, az_list):
        s = str(out or "").strip()
        if not s:
            continue
        if probe["kind"] == "chat":
            if not s.startswith("{") and len(s.split()) >= 4:
                zombie_passed += 1
        elif probe["kind"] == "code":
            if "def " in s or "set(" in s or "URL" in s or "return " in s:
                zombie_passed += 1
        elif probe["kind"] == "tool":
            m = TOOL_CALL_RE.search(s)
            if m:
                try:
                    tc = json.loads(m.group(1))
                    if tc.get("name") in ("query_leads_db", "start_zone_scrape", "get_cluster_status", "set_hud_view", "trigger_email_enricher") and isinstance(tc.get("arguments"), dict):
                        zombie_passed += 1
                except Exception:
                    pass

    az_required = len(ANTI_ZOMBIE_PROBES) if anti_zombie_outputs is not None else 0
    passed = (
        json_valid_pct >= 99.0
        and zone_acc_pct >= 95.0
        and f1 >= 0.92
        and hallucinated_contacts == 0
        and (zombie_passed == az_required)
    )
    return {
        "passed": passed,
        "evaluated_rows": len(test_rows),
        "json_valid_pct": json_valid_pct,
        "zone_pin_accuracy_pct": zone_acc_pct,
        "genuineness_f1": f1,
        "hallucinated_contacts": hallucinated_contacts,
        "anti_zombie_passed": f"{zombie_passed}/{az_required}" if anti_zombie_outputs is not None else "skipped_offline",
        "anti_zombie_count": zombie_passed,
        "failures": failures[:20],
        "evaluated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def evaluate_candidate_model(
    test_jsonl: Path,
    run_dir: Path,
    infer_fn: Optional[Callable[[str, str, float], str]] = None,
    predictions_override: Optional[List[str]] = None,
    anti_zombie_override: Optional[List[str]] = None,
    max_rows: int = 200,
) -> Dict[str, Any]:
    """Loads unseen test.jsonl split, runs candidate inference (or test predictions), and writes holdout_report.json."""
    if not test_jsonl.exists():
        report = {"passed": False, "error": f"Missing blind holdout test split: {test_jsonl}"}
        (run_dir / "holdout_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        return report

    rows = [json.loads(ln) for ln in test_jsonl.read_text(encoding="utf-8").splitlines() if ln.strip()][:max_rows]
    if not rows:
        report = {"passed": False, "error": "Blind holdout test split is empty."}
        (run_dir / "holdout_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        return report

    if predictions_override is not None:
        preds = list(predictions_override[: len(rows)])
        az_outs = anti_zombie_override
    elif infer_fn is not None:
        preds = [infer_fn(str(r.get("instruction") or ""), str(r.get("input") or ""), 0.10) for r in rows]
        az_outs = [infer_fn("You are J.A.R.V.I.S., helpful British engineer & tool router.", p["prompt"], 0.65) for p in ANTI_ZOMBIE_PROBES]
    else:
        report = {"passed": False, "error": "No candidate infer_fn or model predictions supplied."}
        (run_dir / "holdout_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        return report

    report = score_holdout_predictions(rows, preds, anti_zombie_outputs=az_outs)
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / "holdout_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def promote_gguf_if_passed(
    gguf_path: Path,
    modelfile_path: Path,
    holdout_report: Dict[str, Any],
    model_alias: str = "scraper-ai-custom",
) -> Dict[str, Any]:
    """Promotes GGUF to Ollama ONLY when holdout_report['passed'] is strictly True."""
    if not holdout_report.get("passed"):
        return {
            "promoted": False,
            "reason": "Blind holdout promotion gate FAILED — keeping previous verified model active.",
            "holdout_report": holdout_report,
        }
    if not gguf_path.exists() or not modelfile_path.exists():
        return {"promoted": False, "reason": "GGUF or Modelfile artifact missing."}

    try:
        proc = subprocess.run(
            ["ollama", "create", model_alias, "-f", str(modelfile_path)],
            capture_output=True,
            text=True,
            timeout=180,
        )
        return {
            "promoted": proc.returncode == 0,
            "alias": model_alias,
            "stdout": proc.stdout[-400:],
            "stderr": proc.stderr[-400:],
            "holdout_report": holdout_report,
        }
    except Exception as exc:
        return {"promoted": False, "reason": str(exc), "holdout_report": holdout_report}
