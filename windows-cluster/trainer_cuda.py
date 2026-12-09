"""
windows-cluster/trainer_cuda.py
Dedicated Cool 4-Bit QLoRA Fine-Tuning Worker for NVIDIA RTX 3050 (6 GB) PC.
Pauses automatically whenever GPU temp reaches >= 74C so hardware stays cool 24/7.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path


def get_nvidia_temp() -> int:
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=2.0,
        )
        return int(float(res.stdout.strip().splitlines()[0]))
    except Exception:
        return 0


def run_cool_qlora_training(
    jsonl_path: Path,
    out_dir: Path,
    base_model: str = "Qwen/Qwen2.5-0.5B-Instruct",
    max_temp_c: int = 74,
    max_samples: int = 1000,
) -> None:
    if not jsonl_path.exists():
        print(f"No training dataset yet at {jsonl_path}")
        sys.exit(0)

    lines = [json.loads(ln) for ln in jsonl_path.read_text(encoding="utf-8").splitlines() if ln.strip()][-max_samples:]
    if len(lines) < 20:
        print(f"Need at least 20 cleaned leads in {jsonl_path} before fine-tuning (found {len(lines)}).")
        sys.exit(0)

    try:
        import torch
        from datasets import Dataset
        from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
        from transformers import (
            AutoModelForCausalLM,
            AutoTokenizer,
            BitsAndBytesConfig,
            Trainer,
            TrainerCallback,
            TrainingArguments,
        )
    except ImportError as exc:
        print(f"Install CUDA LoRA deps on RTX 3050 PC: pip install torch transformers peft bitsandbytes datasets ({exc})")
        sys.exit(1)

    if not torch.cuda.is_available():
        print("CUDA GPU not detected — skipping QLoRA weight training cleanly (Vector RAG still active).")
        sys.exit(0)

    class ThermalGuardCallback(TrainerCallback):
        def on_step_end(self, args, state, control, **kwargs):
            temp = get_nvidia_temp()
            while temp >= max_temp_c:
                print(f"[ThermalGuard] GPU {temp}C >= {max_temp_c}C — cooling 12s...")
                time.sleep(12.0)
                temp = get_nvidia_temp()
            return control

    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.float16, bnb_4bit_quant_type="nf4")
    tokenizer = AutoTokenizer.from_pretrained(base_model)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(base_model, quantization_config=bnb, device_map="auto")
    model = prepare_model_for_kbit_training(model)
    lora_cfg = LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05, task_type="CAUSAL_LM")
    model = get_peft_model(model, lora_cfg)

    def fmt(row):
        txt = f"### Instruction:\n{row['instruction']}\n### Input:\n{row['input']}\n### Response:\n{row['output']}"
        tok = tokenizer(txt, truncation=True, max_length=256, padding="max_length")
        tok["labels"] = tok["input_ids"].copy()
        return tok

    ds = Dataset.from_list(lines).map(fmt, remove_columns=list(lines[0].keys()))
    out_dir.mkdir(parents=True, exist_ok=True)
    args = TrainingArguments(
        output_dir=str(out_dir),
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        num_train_epochs=1,
        learning_rate=2e-4,
        fp16=True,
        logging_steps=10,
        save_strategy="no",
        report_to=[],
    )
    trainer = Trainer(model=model, args=args, train_dataset=ds, callbacks=[ThermalGuardCallback()])
    trainer.train()
    model.save_pretrained(str(out_dir))
    print(f"[QLoRA] Saved thermally-safe adapter to {out_dir}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--dataset", default="training_data/leads_train.jsonl")
    p.add_argument("--out", default="training_data/lora_adapter")
    p.add_argument("--model", default="Qwen/Qwen2.5-0.5B-Instruct")
    p.add_argument("--max-temp", type=int, default=74)
    a = p.parse_args()
    run_cool_qlora_training(Path(a.dataset), Path(a.out), a.model, max_temp_c=a.max_temp)
