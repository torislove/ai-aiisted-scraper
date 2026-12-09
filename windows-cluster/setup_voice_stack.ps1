# windows-cluster/setup_voice_stack.ps1
# Sets up Local Native Python Voice Stack (NO Docker / vmmemWSL):
#   - Kokoro-82M CPU ONNX (`kokoro-onnx` + `soundfile`) -> ~300-400 MB RAM, 0 VRAM
#   - Indian English STT (`faster-whisper`) -> `small` int8 on CPU with DOMAIN_PROMPT
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ModelDir = Join-Path $Root "models_voice"
New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null

Write-Host "[VOICE-STACK] Installing kokoro-onnx, faster-whisper, and soundfile..." -ForegroundColor Cyan
python -m pip install --upgrade --prefer-binary kokoro-onnx faster-whisper soundfile

$Base = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
foreach ($File in @("kokoro-v1.0.onnx", "voices-v1.0.bin")) {
    $Dest = Join-Path $ModelDir $File
    if (-not (Test-Path $Dest) -or (Get-Item $Dest).Length -lt 1000000) {
        Write-Host "[VOICE-STACK] Downloading $File..." -ForegroundColor Cyan
        curl.exe -L --retry 3 -o $Dest "$Base/$File"
    }
}
Write-Host "[VOICE-STACK] Complete! Native Python Kokoro-82M + faster-whisper ready (0 Docker, 0 VRAM)." -ForegroundColor Green
