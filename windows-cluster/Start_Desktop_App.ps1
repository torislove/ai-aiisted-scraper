<#
.SYNOPSIS
Launches J.A.R.V.I.S. Scraper Cyber Command as a standalone native Windows Desktop App window.
Reuses an already-running :8000 cluster node cleanly or starts Ollama + FastAPI silently in the background.
#>
param(
    [int]$Port = 8000,
    [string]$PerfMode = "work_safe",
    [switch]$NoBrowser
)
$ErrorActionPreference = "Continue"
$ClusterDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ClusterDir

$env:PYTHONUTF8 = "1"
$env:OLLAMA_VULKAN = "1"
if (-not $env:PERF_MODE) { $env:PERF_MODE = $PerfMode }

# 1) Check if cluster server is already healthy (do not interrupt active scraping)
$ServerAlive = $false
try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/cluster/status" -TimeoutSec 2
    if ($resp.ok) { $ServerAlive = $true }
} catch {}

if (-not $ServerAlive) {
    # Ensure Ollama local server is running if installed
    $OllamaUp = $false
    try {
        $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 2
        $OllamaUp = $true
    } catch {}
    if (-not $OllamaUp -and (Get-Command ollama -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden
        Start-Sleep -Seconds 2
    }

    Start-Process -FilePath "python" -ArgumentList "-m uvicorn node:app --host 0.0.0.0 --port $Port" -WorkingDirectory $ClusterDir -WindowStyle Hidden
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 650
        try {
            $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/cluster/status" -TimeoutSec 2
            if ($resp.ok) { $ServerAlive = $true; break }
        } catch {}
    }
}

if ($NoBrowser) { exit 0 }

# 2) Open dedicated borderless Desktop App window using Windows Edge / Chrome
$AppUrl = "http://127.0.0.1:$Port/"
$ProfileDir = Join-Path $env:LOCALAPPDATA "ScraperCyberCommand\WebProfile"
New-Item -ItemType Directory -Force -Path $ProfileDir | Out-Null

$BrowserCandidates = @(
    (Join-Path $env:ProgramFiles "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path $env:LOCALAPPDATA "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Google\Chrome\Application\chrome.exe"),
    (Join-Path $env:LOCALAPPDATA "Google\Chrome\Application\chrome.exe")
) | Where-Object { $_ -and (Test-Path $_) }

$AppExe = $BrowserCandidates | Select-Object -First 1
if ($AppExe) {
    Start-Process -FilePath $AppExe -ArgumentList "--app=$AppUrl", "--window-size=1480,920", "--user-data-dir=`"$ProfileDir`""
} else {
    Start-Process $AppUrl
}
