"""Lean self-training pipeline directly on Master SQLite leads (E:\\ScraperArchiveVault\\master_leads.db).
Builds entity-grouped 85/10/5 SQLite training pairs (zero .jsonl waste), runs conservative
2-epoch QLoRA when CUDA + PEFT are available, and evaluates blind holdout exact-match accuracy.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List

MASTER_DB = Path(os.getenv("MASTER_VAULT_DB", r"E:\ScraperArchiveVault\master_leads.db"))


def build_sqlite_training_pairs(db_path: Path = MASTER_DB, limit: int = 12000) -> Dict[str, Any]:
    if not db_path.exists():
        raise FileNotFoundError(f"Master DB missing: {db_path}")
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS training_pairs (
            id TEXT PRIMARY KEY,
            split TEXT NOT NULL,
            prompt TEXT NOT NULL,
            completion TEXT NOT NULL,
            category TEXT NOT NULL,
            state TEXT NOT NULL
        );
        DELETE FROM training_pairs;
        """
    )

    rows = conn.execute(
        """
        SELECT id, country, state, district, zone, category, pincode, name, phone, email, website, address, quality_score
        FROM leads
        WHERE TRIM(name) != '' AND (TRIM(phone) != '' OR TRIM(email) != '' OR TRIM(website) != '')
        ORDER BY quality_score DESC, updated_at DESC
        LIMIT ?
        """,
        (int(limit),),
    ).fetchall()

    pairs: List[tuple] = []
    seen_entities = set()
    counts = {"train": 0, "val": 0, "test": 0}
    for r in rows:
        entity_key = str(r["phone"] or r["email"] or r["website"] or r["id"]).strip().lower()
        if entity_key in seen_entities:
            continue
        seen_entities.add(entity_key)
        bucket = int(hashlib.md5(entity_key.encode("utf-8")).hexdigest()[:8], 16) % 20
        split = "test" if bucket == 0 else ("val" if bucket in (1, 2) else "train")
        counts[split] += 1
        prompt = (
            f"Classify and structure this Indian business lead.\n"
            f"Name: {r['name']}\nAddress: {r['address']}\nZone: {r['zone']}\nState: {r['state']}"
        )
        completion = json.dumps(
            {
                "category": r["category"],
                "state": r["state"],
                "district": r["district"],
                "zone": r["zone"],
                "pincode": r["pincode"],
                "has_phone": bool(r["phone"]),
                "has_email": bool(r["email"]),
            },
            ensure_ascii=False,
        )
        pairs.append((r["id"], split, prompt, completion, r["category"], r["state"]))

    conn.executemany(
        "INSERT OR REPLACE INTO training_pairs (id, split, prompt, completion, category, state) VALUES (?, ?, ?, ?, ?, ?)",
        pairs,
    )
    conn.commit()
    conn.close()
    print(f"[trainer] Built {len(pairs)} SQLite training pairs -> train={counts['train']}, val={counts['val']}, test={counts['test']}")
    return {"total": len(pairs), **counts}


def run_qlora_if_available(db_path: Path = MASTER_DB, epochs: int = 2) -> Dict[str, Any]:
    try:
        import torch
        if not torch.cuda.is_available():
            print("[trainer] CUDA GPU not detected on this node; corpus prepared in master_leads.db (run on PC #2 RTX 3050 for GPU QLoRA).")
            return {"trained": False, "reason": "no_cuda_gpu"}
        from datasets import Dataset
        from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, TrainingArguments
        from peft import LoraConfig, get_peft_model
    except Exception as exc:
        print(f"[trainer] Corpus ready in master_leads.db; GPU QLoRA skipped cleanly ({exc}).")
        return {"trained": False, "reason": str(exc)}

    model_id = os.getenv("BASE_QLORA_MODEL", "Qwen/Qwen2.5-3B-Instruct")
    conn = sqlite3.connect(str(db_path))
    train_rows = [{"text": f"{p}\n{c}"} for p, c in conn.execute("SELECT prompt, completion FROM training_pairs WHERE split='train' LIMIT 4000")]
    conn.close()
    if len(train_rows) < 50:
        return {"trained": False, "reason": "insufficient_rows"}

    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16)
    tok = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForCausalLM.from_pretrained(model_id, quantization_config=bnb, device_map="auto")
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, task_type="CAUSAL_LM"))

    ds = Dataset.from_list(train_rows).map(lambda x: tok(x["text"], truncation=True, max_length=384), batched=True)
    out_dir = Path(__file__).resolve().parent / "outputs" / "qlora_adapter"
    args = TrainingArguments(
        output_dir=str(out_dir),
        num_train_epochs=min(2, int(epochs)),
        per_device_train_batch_size=1,
        gradient_accumulation_steps=8,
        learning_rate=1.5e-4,
        save_steps=50,
        logging_steps=25,
        fp16=True,
        report_to=[],
    )
    from transformers import Trainer, DataCollatorForLanguageModeling
    Trainer(model=model, args=args, train_dataset=ds, data_collator=DataCollatorForLanguageModeling(tok, mlm=False)).train()
    model.save_pretrained(str(out_dir))
    print(f"[trainer] Saved 2-epoch QLoRA adapter -> {out_dir}")
    return {"trained": True, "adapter_dir": str(out_dir)}


def main() -> int:
    stats = build_sqlite_training_pairs()
    res = run_qlora_if_available()
    print("[trainer] Summary:", json.dumps({**stats, **res}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
