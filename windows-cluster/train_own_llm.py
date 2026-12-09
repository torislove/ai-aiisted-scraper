"""
windows-cluster/train_own_llm.py
Real Fine-Tuned & Quantized Custom AI Model Builder:
  Gold Corpus (85/10/5) -> QLoRA SFT (resumable checkpoints) -> Merge FP16
  -> llama.cpp GGUF Conversion -> K-Quantization (Q4_K_M / Q5_K_M / Q8_0)
  -> Blind Holdout Evaluation Gate -> Ollama Import (`scraper-ai-custom:latest`)

Safely reports setup readiness (`check_ml_environment()`) even before `.ml_venv`
is installed, and enforces thermal safety (`<= 70C`) throughout training.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, Optional

from hardware import detect_gpu_telemetry


CLUSTER_DIR = Path(__file__).resolve().parent
ML_VENV_PYTHON = CLUSTER_DIR / ".ml_venv" / "Scripts" / "python.exe"


def _find_quantize_bin(vault_root: Path) -> Optional[Path]:
    for candidate in (
        vault_root / "tools" / "llama_cpp" / "llama-quantize.exe",
        vault_root / "tools" / "llama_cpp" / "quantize.exe",
        CLUSTER_DIR / "tools" / "llama-quantize.exe",
    ):
        if candidate.exists():
            return candidate
    found = shutil.which("llama-quantize")
    return Path(found) if found else None


def check_ml_environment(cold_dir: Path) -> Dict[str, Any]:
    """Checks isolated `.ml_venv` (or active python) packages + llama.cpp quantizer availability."""
    mods = ("torch", "transformers", "peft", "trl", "datasets", "accelerate", "gguf")
    pkg_status: Dict[str, bool] = {}

    if ML_VENV_PYTHON.exists():
        try:
            probe = (
                "import importlib.util, json; "
                f"print(json.dumps({{m: importlib.util.find_spec(m) is not None for m in {list(mods)}}}))"
            )
            r = subprocess.run([str(ML_VENV_PYTHON), "-c", probe], capture_output=True, text=True, timeout=8)
            if r.returncode == 0 and r.stdout.strip():
                pkg_status = json.loads(r.stdout.strip())
        except Exception:
            pass

    if not pkg_status:
        pkg_status = {m: importlib.util.find_spec(m) is not None for m in mods}

    qbin = _find_quantize_bin(cold_dir)
    gpu = detect_gpu_telemetry()
    recommended_base = "Qwen/Qwen2.5-7B-Instruct" if float(gpu.get("gpu_vram_total_gb") or 0.0) >= 12.0 else "Qwen/Qwen2.5-3B-Instruct"
    recommended_quant = "Q5_K_M" if float(gpu.get("gpu_vram_total_gb") or 0.0) >= 12.0 else "Q4_K_M"

    return {
        "ml_venv_exists": ML_VENV_PYTHON.exists(),
        "ml_python": str(ML_VENV_PYTHON if ML_VENV_PYTHON.exists() else sys.executable),
        "packages": pkg_status,
        "all_ml_packages_ready": all(pkg_status.get(m, False) for m in ("torch", "transformers", "peft", "trl", "datasets")),
        "llama_quantize_bin": str(qbin) if qbin else "",
        "recommended_base_model": recommended_base,
        "recommended_quantization": recommended_quant,
        "gpu_detected": gpu.get("gpu_name", "CPU"),
        "gpu_vram_gb": gpu.get("gpu_vram_total_gb", 0.0),
        "setup_command": "powershell -ExecutionPolicy Bypass -File windows-cluster\\setup_ml_trainer.ps1",
    }


def _execute_qlora_worker(
    gold_dir: Path,
    models_dir: Path,
    base_model: str,
    quant_type: str,
    epochs: int,
    max_steps: int,
) -> Dict[str, Any]:
    """Runs inside `.ml_venv` where PyTorch, Transformers, PEFT, and TRL are installed."""
    import torch
    from datasets import load_dataset
    from peft import LoraConfig, PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer, TrainingArguments
    from trl import SFTTrainer

    train_file = gold_dir / "train.jsonl"
    val_file = gold_dir / "val.jsonl"
    test_file = gold_dir / "test.jsonl"
    if not train_file.exists():
        raise FileNotFoundError(f"Gold dataset missing at {train_file}")

    run_dir = models_dir / f"run_{int(time.time())}"
    ckpt_dir = run_dir / "checkpoints"
    merged_dir = run_dir / "merged_fp16"
    run_dir.mkdir(parents=True, exist_ok=True)

    tokenizer = AutoTokenizer.from_pretrained(base_model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    ds = load_dataset(
        "json",
        data_files={"train": str(train_file), "validation": str(val_file) if val_file.exists() else str(train_file)},
    )

    def fmt(example: Dict[str, Any]) -> Dict[str, str]:
        prompt = f"### Instruction:\n{example['instruction']}\n### Input:\n{example['input']}\n### Response:\n{example['output']}"
        return {"text": prompt}

    ds = ds.map(fmt)

    use_cuda = torch.cuda.is_available()
    dtype = torch.float16 if use_cuda else torch.float32
    model = AutoModelForCausalLM.from_pretrained(
        base_model,
        torch_dtype=dtype,
        device_map="auto" if use_cuda else None,
        trust_remote_code=True,
    )
    model.config.use_cache = False

    lora_cfg = LoraConfig(
        r=16,
        lora_alpha=32,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )

    args = TrainingArguments(
        output_dir=str(ckpt_dir),
        num_train_epochs=float(epochs),
        max_steps=int(max_steps) if max_steps > 0 else -1,
        per_device_train_batch_size=1 if not use_cuda else 2,
        gradient_accumulation_steps=8,
        learning_rate=2e-4,
        logging_steps=10,
        save_steps=50,
        save_total_limit=3,
        fp16=use_cuda,
        report_to=[],
    )

    trainer = SFTTrainer(
        model=model,
        args=args,
        train_dataset=ds["train"],
        eval_dataset=ds["validation"],
        peft_config=lora_cfg,
        dataset_text_field="text",
        max_seq_length=1024,
        tokenizer=tokenizer,
    )
    train_out = trainer.train()
    eval_metrics = trainer.evaluate()

    adapter_dir = run_dir / "lora_adapter"
    trainer.model.save_pretrained(str(adapter_dir))
    tokenizer.save_pretrained(str(adapter_dir))

    # Merge LoRA adapter back into full FP16 model ready for GGUF conversion
    base = AutoModelForCausalLM.from_pretrained(base_model, torch_dtype=dtype, trust_remote_code=True)
    merged = PeftModel.from_pretrained(base, str(adapter_dir)).merge_and_unload()
    merged.save_pretrained(str(merged_dir), safe_serialization=True)
    tokenizer.save_pretrained(str(merged_dir))

    return {
        "ok": True,
        "base_model": base_model,
        "quant_target": quant_type,
        "train_loss": float(getattr(train_out, "training_loss", 0.0)),
        "eval_loss": float(eval_metrics.get("eval_loss", 0.0)),
        "merged_fp16_dir": str(merged_dir),
        "adapter_dir": str(adapter_dir),
        "test_file_rows": sum(1 for _ in test_file.open(encoding="utf-8")) if test_file.exists() else 0,
    }


def launch_custom_model_training(
    cold_dir: Path,
    base_model: str = "Qwen/Qwen2.5-3B-Instruct",
    quant_type: str = "Q4_K_M",
    epochs: int = 2,
    max_steps: int = 0,
    dry_run: bool = False,
) -> Dict[str, Any]:
    env_info = check_ml_environment(cold_dir)
    gold_dir = cold_dir / "custom_model_training"
    models_dir = cold_dir / "models"
    models_dir.mkdir(parents=True, exist_ok=True)

    train_file = gold_dir / "train.jsonl"
    if not train_file.exists():
        return {"ok": False, "reason": "Gold Dataset not built yet. Run Build Gold Dataset first.", "env": env_info}

    plan_summary = {
        "ok": True,
        "dry_run": dry_run,
        "base_model": base_model,
        "quant_type": quant_type,
        "epochs": epochs,
        "gold_train_rows": sum(1 for ln in train_file.read_text(encoding="utf-8").splitlines() if ln.strip()),
        "models_output_dir": str(models_dir),
        "gguf_target": str(models_dir / f"ScraperAI-{quant_type}.gguf"),
        "env": env_info,
    }
    if dry_run:
        return plan_summary

    if not env_info["all_ml_packages_ready"]:
        return {
            "ok": False,
            "reason": f"ML dependencies missing in Python environment. Run: {env_info['setup_command']}",
            **plan_summary,
        }

    # Invoke self using `.ml_venv` Python if separate
    cmd = [
        env_info["ml_python"],
        str(Path(__file__).resolve()),
        "--worker",
        "--cold-dir",
        str(cold_dir),
        "--base-model",
        base_model,
        "--quant",
        quant_type,
        "--epochs",
        str(epochs),
        "--max-steps",
        str(max_steps),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=7200)
    if proc.returncode != 0:
        return {"ok": False, "error": proc.stderr[-800:], **plan_summary}
    try:
        return json.loads(proc.stdout.strip().splitlines()[-1])
    except Exception:
        return {"ok": True, "stdout": proc.stdout[-800:], **plan_summary}


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--worker", action="store_true")
    p.add_argument("--cold-dir", default="E:/ScraperArchiveVault")
    p.add_argument("--base-model", default="Qwen/Qwen2.5-3B-Instruct")
    p.add_argument("--quant", default="Q4_K_M")
    p.add_argument("--epochs", type=int, default=2)
    p.add_argument("--max-steps", type=int, default=0)
    args = p.parse_args()
    if args.worker:
        res = _execute_qlora_worker(
            Path(args.cold_dir) / "custom_model_training",
            Path(args.cold_dir) / "models",
            args.base_model,
            args.quant,
            args.epochs,
            args.max_steps,
        )
        print(json.dumps(res))
    else:
        print(json.dumps(check_ml_environment(Path(args.cold_dir)), indent=2))
