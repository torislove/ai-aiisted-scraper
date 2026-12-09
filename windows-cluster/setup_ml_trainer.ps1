# windows-cluster/setup_ml_trainer.ps1
# Sets up an isolated Python ML environment (.ml_venv) for building your own custom
# QLoRA-trained & GGUF-quantized AI model without polluting the main server runtime.

$ErrorActionPreference = "Stop"
$ClusterDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvDir = Join-Path $ClusterDir ".ml_venv"
$VaultRoot = if (Test-Path "E:\ScraperArchiveVault") { "E:\ScraperArchiveVault" } else { Join-Path $ClusterDir "archive_vault" }
$ModelsDir = Join-Path $VaultRoot "models"
$ToolsDir = Join-Path $VaultRoot "tools\llama_cpp"

New-Item -ItemType Directory -Force -Path $ModelsDir | Out-Null
New-Item -ItemType Directory -Force -Path $ToolsDir | Out-Null

if (-not (Test-Path $VenvDir)) {
    Write-Host "[ML-SETUP] Creating isolated Python virtual environment at $VenvDir..." -ForegroundColor Cyan
    python -m venv $VenvDir
}

$PyExe = Join-Path $VenvDir "Scripts\python.exe"
$PipExe = Join-Path $VenvDir "Scripts\pip.exe"

Write-Host "[ML-SETUP] Upgrading pip..." -ForegroundColor Cyan
& $PyExe -m pip install --upgrade pip

$HasNvidia = $null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
if ($HasNvidia) {
    Write-Host "[ML-SETUP] NVIDIA GPU detected -> Installing CUDA PyTorch + QLoRA stack (transformers, peft, trl, bitsandbytes)..." -ForegroundColor Green
    & $PipExe install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124
    & $PipExe install transformers peft trl datasets accelerate bitsandbytes huggingface_hub gguf sentencepiece protobuf
} else {
    Write-Host "[ML-SETUP] Installing Universal CPU/DirectML QLoRA + GGUF stack..." -ForegroundColor Yellow
    & $PipExe install torch transformers peft trl datasets accelerate huggingface_hub gguf sentencepiece protobuf
}

Write-Host "[ML-SETUP] Environment ready! Put llama-quantize.exe in $ToolsDir (or Ollama will handle direct import where supported)." -ForegroundColor Green
Write-Host "[ML-SETUP] Models Directory: $ModelsDir"
