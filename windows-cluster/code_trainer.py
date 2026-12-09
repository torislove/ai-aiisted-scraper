"""
windows-cluster/code_trainer.py
Deep Codebase + 12-Engine + Multi-PC Dispatch + Public OSS Repository AI Trainer.
Reads all engines in `../server/src/engines/*`, `../local-engine/*`, and `windows-cluster/*.py`,
learns zone-to-zone dispatch, 4-quadrant micro-grid zoom, cooldown healing, and lawful public
commercial POI schemas (OSM Taginfo + GitHub/Wikipedia B2B taxonomies), then trains vectors
and recompiles `jarvis-master-brain` so J.A.R.V.I.S. understands the entire codebase end-to-end.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import httpx

from db import ClusterDB
from google_categories import sync_all_google_categories_to_tree


REPO_ROOT = Path(__file__).resolve().parent.parent
ENGINES_DIR = REPO_ROOT / "server" / "src" / "engines"
LOCAL_ENGINE_DIR = REPO_ROOT / "local-engine"
CLUSTER_DIR = Path(__file__).resolve().parent


def inspect_codebase_playbooks() -> List[Dict[str, str]]:
    facts: List[Dict[str, str]] = []

    if ENGINES_DIR.exists():
        for eng_dir in sorted(ENGINES_DIR.iterdir()):
            if not eng_dir.is_dir():
                continue
            idx_js = eng_dir / "index.js"
            snippet = ""
            if idx_js.exists():
                try:
                    lines = idx_js.read_text(encoding="utf-8", errors="ignore").splitlines()[:45]
                    snippet = " ".join(ln.strip() for ln in lines if ln.strip() and not ln.strip().startswith("import "))[:320]
                except Exception:
                    pass
            facts.append(
                {
                    "module": f"engine:{eng_dir.name}",
                    "instruction": f"How does the {eng_dir.name} scraping engine work inside this codebase?",
                    "output": f"Engine '{eng_dir.name}' in server/src/engines/{eng_dir.name}: {snippet or 'Registered modular extractor.'}",
                }
            )

    for folder, label in ((LOCAL_ENGINE_DIR, "local-engine"), (CLUSTER_DIR, "windows-cluster")):
        if not folder.exists():
            continue
        for f in sorted(folder.iterdir()):
            if f.is_file() and f.suffix in (".py", ".js") and f.name != "test_cluster.py":
                try:
                    head = f.read_text(encoding="utf-8", errors="ignore")[:500].replace("\n", " ")
                    facts.append(
                        {
                            "module": f"{label}/{f.name}",
                            "instruction": f"What is the responsibility of {label}/{f.name}?",
                            "output": f"Module {label}/{f.name}: {head[:280]}",
                        }
                    )
                except Exception:
                    pass

    # Deeply inspect Main Orchestrator, Clean-Data Mergers, Dispatch Planner, & 3D Core UI
    core_files = [
        (REPO_ROOT / "server" / "src" / "orchestrator.js", "server/orchestrator.js"),
        (REPO_ROOT / "server" / "src" / "coldStore.js", "server/coldStore.js"),
        (REPO_ROOT / "server" / "src" / "geo.js", "server/geo.js"),
        (REPO_ROOT / "server" / "src" / "taxonomy.js", "server/taxonomy.js"),
        (REPO_ROOT / "server" / "src" / "services" / "dispatchPlanner.js", "services/dispatchPlanner.js"),
        (REPO_ROOT / "server" / "src" / "services" / "goldenMerger.js", "services/goldenMerger.js"),
        (REPO_ROOT / "server" / "src" / "services" / "leadEnricher.js", "services/leadEnricher.js"),
        (REPO_ROOT / "server" / "src" / "services" / "engineMatrix.js", "services/engineMatrix.js"),
        (REPO_ROOT / "server" / "src" / "services" / "engineHealth.js", "services/engineHealth.js"),
        (REPO_ROOT / "server" / "src" / "services" / "emailBackfill.js", "services/emailBackfill.js"),
        (REPO_ROOT / "server" / "src" / "services" / "queryNormalizer.js", "services/queryNormalizer.js"),
        (CLUSTER_DIR / "static" / "core.js", "ui/core.js"),
    ]
    for path_obj, mod_name in core_files:
        if not path_obj.exists():
            continue
        try:
            txt = path_obj.read_text(encoding="utf-8", errors="ignore")[:700].replace("\n", " ")
            facts.append(
                {
                    "module": mod_name,
                    "instruction": f"How does {mod_name} work inside the orchestrator and clean-data architecture?",
                    "output": f"{mod_name}: {txt[:340]}",
                }
            )
        except Exception:
            pass

    facts.extend(
        [
            {
                "module": "taxonomy:umbrella_subcategory_flow",
                "instruction": "How do umbrellas, subcategories, and buyer synonyms drive normal scraping?",
                "output": (
                    "Each Umbrella (such as Software & Technology, Healthcare, Retail, Manufacturing) branches into Sub-Umbrellas "
                    "and specific Sub-Categories (229+ categories total), plus Wildcard All-Business sweeps. queryNormalizer and estimator "
                    "expand every sub-category into local country buyer synonyms (e.g. India 'Nursing Home', '1 Gram Gold', 'SaaS') so no business is missed."
                ),
            },
            {
                "module": "orchestrator:6_stage_pipeline",
                "instruction": "How does the 6-stage orchestrator scraping pipeline execute and enhance leads?",
                "output": (
                    "Stage 1 normalizes category + native synonyms. Stage 2 locks each PC strictly onto 1 State ('single_state' or 'one_state_per_pc') "
                    "and selects District/Mandal coordinates. Stage 3 runs up to 12 engines concurrently (gmap_direct, gosom, justdial, indiamart, practo, "
                    "serp_social, osm, yellowpages, nppes, intl_dirs, contact_enrich, micro_grid_zoom). Stage 4 triggers 4-quadrant NW/NE/SW/SE micro-grid zoom "
                    "whenever dense zones exceed 45 hits. Stage 5 visits websites for email/MX verification & normalizes phones. Stage 6 runs goldenMerger dedup "
                    "and flushes 25-lead checkpoints to SQLite WAL + SSD Vector + E:\\ Vault."
                ),
            },
            {
                "module": "dispatch:zone_to_zone",
                "instruction": "How does multi-computer job dispatching and missing-lead prevention work?",
                "output": (
                    "Coordinator enforces Strict 1-PC-1-State Locking and Zone-by-Zone Sequential Dispatch (priority = zone_idx*1000 + cat_idx), "
                    "finishing Zone #1 across 100% of all 239+ categories/subcategories/umbrellas/wildcards & all professionals BEFORE advancing to Zone #2, "
                    "matching scraper.co.in completeness across 555,734 Indian villages & global atlases. Runs Work-Safe on Main PC (10GB reserve, <=68C) "
                    "and delegates heavier parallel batches to worker PCs while segregating clean data into Country/State/Category Vault shards."
                ),
            },
            {
                "module": "compliance:public_directories",
                "instruction": "What data boundaries apply to extraction?",
                "output": (
                    "Only publicly listed commercial business directory data is extracted. No unauthorized intrusion, "
                    "no bypassing access controls, and no solving or circumventing CAPTCHAs."
                ),
            },
        ]
    )
    return facts


async def fetch_public_oss_poi_knowledge(db: ClusterDB) -> List[Dict[str, Any]]:
    """Queries public OSM Taginfo keys (shop, amenity, craft, industrial) to discover missing business classes."""
    discovered: List[Dict[str, Any]] = []
    rows_to_tree: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=4.0, headers={"User-Agent": "JarvisCodeTrainer/1.0"}) as client:
        for osm_key, umbrella, sub_u in [
            ("shop", "Retail, Jewellery & Shopping", "OSM Public Commercial Shops"),
            ("craft", "Manufacturing & Industrial", "Artisans, Workshops & Fabricators"),
            ("industrial", "Manufacturing & Industrial", "Industrial Estates & Plants"),
        ]:
            try:
                r = await client.get(
                    "https://taginfo.openstreetmap.org/api/4/key/values",
                    params={"key": osm_key, "page": 1, "rp": 10, "sortname": "count", "sortorder": "desc"},
                )
                if r.status_code != 200:
                    continue
                vals = [
                    str(it.get("value") or "").replace("_", " ").strip().title()
                    for it in ((r.json() or {}).get("data") or [])
                    if str(it.get("value") or "").strip().lower() not in {"yes", "no", "vacant"}
                ]
                if vals:
                    summary = f"Learned top OSM '{osm_key}=*' commercial tags: {', '.join(vals[:6])}."
                    db.record_online_learning(
                        topic=f"OSS Schema ({osm_key}=*)",
                        summary=summary,
                        source_url=f"https://taginfo.openstreetmap.org/keys/{osm_key}",
                        items_added=len(vals[:6]),
                    )
                    discovered.append({"key": osm_key, "values": vals[:6]})
                    for v in vals[:4]:
                        rows_to_tree.append(
                            {
                                "umbrella": umbrella,
                                "sub_umbrella": sub_u,
                                "sub_category": f"{v} ({osm_key.title()})",
                                "synonyms": [v, f"{v} near me", f"{v} wholesale"],
                                "countries": ["IN", "US", "GB", "AU", "AE"],
                                "source": "internet_learned",
                            }
                        )
            except Exception:
                continue
    if rows_to_tree:
        db.upsert_taxonomy_tree_bulk(rows_to_tree)
    return discovered


async def run_full_code_and_repo_training(
    db: ClusterDB,
    vector_trainer: Any,
    train_dir: Path,
    hw: Dict[str, Any],
    log_cb: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    """Step 1 Deep Training: Teaches J.A.R.V.I.S. all codebase engines, dispatch rules, OSS POIs & recompiles Master Brain."""
    if log_cb:
        log_cb("[CODE TRAIN] Inspecting all 12 scraper engines, local-engine & cluster dispatch modules...")

    sync_all_google_categories_to_tree(db)
    code_facts = inspect_codebase_playbooks()
    oss_items = await fetch_public_oss_poi_knowledge(db)

    train_dir.mkdir(parents=True, exist_ok=True)
    curr_path = train_dir / "curriculum_knowledge.jsonl"
    existing_lines: List[str] = []
    if curr_path.exists():
        existing_lines = [ln for ln in curr_path.read_text(encoding="utf-8").splitlines() if ln.strip()]

    # Append crisp code-architecture Q&A pairs cleanly without unbounded growth
    new_rows = [
        json.dumps({"instruction": f["instruction"], "input": f["module"], "output": f["output"]}, ensure_ascii=False)
        for f in code_facts
    ]
    merged = existing_lines[-2500:] + new_rows
    curr_path.write_text("\n".join(merged) + "\n", encoding="utf-8")

    from model_manager import transfer_knowledge_to_model
    distill = await transfer_knowledge_to_model(
        db, vector_trainer, train_dir, hw, target_alias="jarvis-master-brain"
    )
    db.record_llm_event(
        1,
        "code_trained",
        f"Mastered {len(code_facts)} code/engine modules + {len(oss_items)} OSS POI packs; compiled jarvis-master-brain ({distill.get('epoch_acc')}% acc).",
        {"modules": len(code_facts), "oss": len(oss_items)},
    )
    if log_cb:
        log_cb(f"[CODE TRAIN DONE] Learned {len(code_facts)} code modules + {distill.get('categories_transferred', 0)} categories -> jarvis-master-brain ready!")
    return {
        "ok": True,
        "modules_learned": len(code_facts),
        "oss_packs_learned": len(oss_items),
        "categories_total": distill.get("categories_transferred", 0),
        "epoch_acc": distill.get("epoch_acc", 0.0),
        "target_model": distill.get("target_model", "jarvis-master-brain"),
    }
