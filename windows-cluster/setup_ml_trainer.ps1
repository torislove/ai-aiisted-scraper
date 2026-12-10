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

function Resolve-BasePython {
    foreach ($cmdName in @("python", "python3", "py")) {
        $cmd = Get-Command $cmdName -ErrorAction SilentlyContinue
        if ($null -ne $cmd -and $cmd.Source -and ($cmd.Source -notmatch "WindowsApps")) {
            if ($cmdName -eq "py") { return @("py", "-3") }
            return @($cmd.Source, "")
        }
    }
    $localPy = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $localPy) { return @($localPy.FullName, "") }
    throw "Python 3.10+ not found for ML virtual environment creation."
}

if (-not (Test-Path $VenvDir)) {
    $PyInfo = Resolve-BasePython
    Write-Host "[ML-SETUP] Creating isolated Python virtual environment at $VenvDir..." -ForegroundColor Cyan
    if ($PyInfo[1]) {
        & $PyInfo[0] $PyInfo[1] -m venv $VenvDir
    } else {
        & $PyInfo[0] -m venv $VenvDir
    }
}

$PyExe = Join-Path $VenvDir "Scripts\python.exe"
$PipExe = Join-Path $VenvDir "Scripts\pip.exe"

Write-Host "[ML-SETUP] Upgrading pip..." -ForegroundColor Cyan
& $PyExe -m pip install --upgrade pip

$HasNvidia = $null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
if ($HasNvidia) {
    Write-Host "[ML-SETUP] NVIDIA CUDA GPU detected -> Installing CUDA PyTorch + QLoRA stack (transformers, peft, trl, bitsandbytes)..." -ForegroundColor Green
    & $PipExe install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu124
    & $PipExe install transformers peft trl datasets accelerate bitsandbytes huggingface_hub gguf sentencepiece protobuf
} else {
    Write-Host "[ML-SETUP] Installing Universal CPU/DirectML QLoRA + GGUF stack..." -ForegroundColor Yellow
    & $PipExe install torch transformers peft trl datasets accelerate huggingface_hub gguf sentencepiece protobuf
}

$QuantExe = Join-Path $ToolsDir "llama-quantize.exe"
if (-not (Test-Path $QuantExe)) {
    Write-Host "[ML-SETUP] Fetching latest llama-quantize.exe from ggml-org/llama.cpp..." -ForegroundColor Cyan
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest" -Headers @{ "User-Agent" = "ScraperCyberCommand" } -TimeoutSec 25
        $asset = $rel.assets | Where-Object { $_.name -match "win-cuda-cu12.*\.zip$" } | Select-Object -First 1
        if ($null -eq $asset -or (-not $HasNvidia)) {
            $asset = $rel.assets | Where-Object { $_.name -match "win-avx2-x64\.zip$" } | Select-Object -First 1
        }
        if ($null -ne $asset) {
            $zipTmp = Join-Path $env:TEMP "llama_cpp_win.zip"
            Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zipTmp -UseBasicParsing -TimeoutSec 180
            Expand-Archive -Path $zipTmp -DestinationPath $ToolsDir -Force
            Remove-Item $zipTmp -Force -ErrorAction SilentlyContinue
            Write-Host "[ML-SETUP] Installed llama-quantize.exe into $ToolsDir" -ForegroundColor Green
        }
    } catch {
        Write-Host "[ML-SETUP] Note: llama-quantize.exe download deferred ($($_.Exception.Message))." -ForegroundColor Yellow
    }
}
Write-Host "[ML-SETUP] Environment ready! Models Directory: $ModelsDir" -ForegroundColor Green
