<#
.SYNOPSIS
Clean 1-click Work-Safe launcher for the Scraper Cyber-Command + J.A.R.V.I.S. P2P Cluster:
  1) Frees stale :8000 and :5003 processes
  2) Starts Ollama (:11434) with OLLAMA_VULKAN=1 if not already online
  3) Launches FastAPI cluster node (`node:app`) on :8000 in Work-Safe mode
  4) Waits for /api/cluster/status, ensures active Andhra Pradesh Tier-1 sweep is unpaused, and opens the HUD
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $Root
Set-Location $Root

Write-Host "[LAUNCHER] Freeing ports 8000 and 5003..." -ForegroundColor Cyan
node (Join-Path $RepoRoot "scripts\free-port.js") 8000
node (Join-Path $RepoRoot "scripts\free-port.js") 5003

$env:PYTHONUTF8 = "1"
$env:OLLAMA_VULKAN = "1"
$env:PERF_MODE = "work_safe"

$OllamaUp = $false
try {
    $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 2
    $OllamaUp = $true
} catch {}

if (-not $OllamaUp) {
    Write-Host "[LAUNCHER] Starting Ollama Vulkan daemon (:11434)..." -ForegroundColor Yellow
    Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden
    Start-Sleep -Seconds 3
} else {
    Write-Host "[LAUNCHER] Ollama (:11434) already online." -ForegroundColor Green
}

Write-Host "[LAUNCHER] Starting FastAPI Cluster Node (:8000, PERF_MODE=work_safe)..." -ForegroundColor Cyan
$Proc = Start-Process -FilePath "python" -ArgumentList "-m uvicorn node:app --host 0.0.0.0 --port 8000" -WorkingDirectory $Root -PassThru

for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 800
    try {
        $st = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/cluster/status" -TimeoutSec 3
        if ($st.ok) {
            if ($st.summary.cluster_paused) {
                $null = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/api/cluster/resume" -TimeoutSec 5
            }
            if ($st.summary.jobs.total -eq 0) {
                Write-Host "[LAUNCHER] Queue empty -> Launching fresh Andhra Pradesh Tier-1 Events sweep..." -ForegroundColor Yellow
                $body = '{"country":"IN","state_name":"Andhra Pradesh","include_all_google_categories":true,"max_zones":3,"max_categories":0}'
                $null = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/api/campaign/start-state" -ContentType "application/json" -Body $body -TimeoutSec 20
            }
            Write-Host "[LAUNCHER] READY! Leads=$($st.summary.total_leads) Jobs=$($st.summary.jobs.completed)/$($st.summary.jobs.total)" -ForegroundColor Green
            Start-Process "http://127.0.0.1:8000/"
            exit 0
        }
    } catch {}
}
Write-Host "[LAUNCHER] Server PID $($Proc.Id) started; open http://127.0.0.1:8000 manually if still warming up." -ForegroundColor Yellow
