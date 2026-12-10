param(
    [string]$Master = ""
)

$ErrorActionPreference = "SilentlyContinue"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "=== MASTER SCRAPER WORKER JOIN ===" -ForegroundColor Cyan

# Auto-detect Master PC on local LAN if -Master not passed
if (-not $Master) {
    if (Test-Path "http://127.0.0.1:5002") { }
    try {
        $r = Invoke-RestMethod -Uri "http://127.0.0.1:5002/api/health" -TimeoutSec 2
        if ($r.ok) { $Master = "http://127.0.0.1:5002" }
    } catch {}
}

if (-not $Master) {
    $localIps = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "172.*" }).IPAddress
    $prefix = ($localIps | Select-Object -First 1)
    if ($prefix) {
        $base = ($prefix -split '\.')[0..2] -join '.'
        Write-Host "Scanning Wi-Fi ($base.1-254) for Master (:5002)..." -ForegroundColor Yellow
        foreach ($i in 2..40) {
            $cand = "http://$base.${i}:5002"
            try {
                $r = Invoke-RestMethod -Uri "$cand/api/health" -TimeoutSec 1
                if ($r.ok) { $Master = $cand; break }
            } catch {}
        }
    }
}

if (-not $Master) {
    $Master = Read-Host "Enter Master PC URL (e.g. http://192.168.1.9:5002)"
}
$Master = $Master.TrimEnd('/')
$MasterHost = ([Uri]$Master).Host
$UiUrl = "http://${MasterHost}:5174/command"

Write-Host "Master Backend: $Master" -ForegroundColor Green
Write-Host "Opening Master UI in browser: $UiUrl" -ForegroundColor Green
Start-Process $UiUrl

# Ensure dependencies once if missing
if (-not (Test-Path "$Root\server\node_modules")) {
    Write-Host "Installing Node dependencies..." -ForegroundColor Yellow
    npm install --prefix "$Root\server" --no-audit --no-fund
}

Write-Host "Starting ultra-blazing Node worker connected to $Master ..." -ForegroundColor Cyan
node "$Root\local-engine\worker.js" "--master=$Master"
