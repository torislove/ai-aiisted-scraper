# windows-cluster/setup_voice_stack.ps1
# Sets up Local Natural British Voice (Kokoro-82M CPU ONNX on :8880) + Indian English STT (`faster-whisper`)
$ErrorActionPreference = "Continue"

Write-Host "[VOICE-STACK] Checking Docker Desktop for Kokoro-82M CPU ONNX (:8880)..." -ForegroundColor Cyan
$DockerOk = $false
try {
    docker ps 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $DockerOk = $true }
} catch {}

if ($DockerOk) {
    $Existing = docker ps -a --filter "name=kokoro-tts" --format "{{.Names}}" 2>$null
    if ($Existing -eq "kokoro-tts") {
        Write-Host "[VOICE-STACK] Starting existing kokoro-tts container..." -ForegroundColor Green
        docker start kokoro-tts
    } else {
        Write-Host "[VOICE-STACK] Launching Kokoro-82M CPU container (0 VRAM, ~300 MB RAM) on port 8880..." -ForegroundColor Green
        docker run -d --name kokoro-tts -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu
    }
} else {
    Write-Host "[VOICE-STACK] Docker Desktop daemon is not running — start Docker Desktop and re-run this script for Kokoro TTS (:8880)." -ForegroundColor Yellow
}

Write-Host "[VOICE-STACK] Installing faster-whisper + soundfile for Indian-English domain STT..." -ForegroundColor Cyan
python -m pip install --upgrade faster-whisper soundfile python-multipart
Write-Host "[VOICE-STACK] Complete! Test voice in J.A.R.V.I.S. HUD or http://127.0.0.1:8880/web" -ForegroundColor Green
