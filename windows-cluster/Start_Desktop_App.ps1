<#
.SYNOPSIS
Launches J.A.R.V.I.S. Scraper Cyber Command as a standalone native Windows Desktop App window.
Auto-detects Python (skipping Windows Store stubs), sets GPU-appropriate Ollama backend (CUDA vs Vulkan),
logs startup telemetry to logs\node_boot.log, and waits cleanly for /api/health before opening the UI.
#>
param(
    [int]$Port = 8000,
    [string]$PerfMode = "",
    [switch]$NoBrowser
)
$ErrorActionPreference = "Continue"
$ClusterDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ClusterDir

$LogDir = Join-Path $ClusterDir "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$BootOut = Join-Path $LogDir "node_boot.log"
$BootErr = Join-Path $LogDir "node_boot_err.log"

function Resolve-RealPython {
    foreach ($cmdName in @("python", "python3", "py")) {
        $cmd = Get-Command $cmdName -ErrorAction SilentlyContinue
        if ($null -ne $cmd -and $cmd.Source -and ($cmd.Source -notmatch "WindowsApps")) {
            if ($cmdName -eq "py") { return @("py", "-3") }
            return @($cmd.Source, "")
        }
    }
    $localPy = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $localPy) { return @($localPy.FullName, "") }
    $progPy = Get-ChildItem -Path "$env:ProgramFiles\Python3*\python.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $progPy) { return @($progPy.FullName, "") }
    return @("", "")
}

function Resolve-OllamaExe {
    $cmd = Get-Command ollama -ErrorAction SilentlyContinue
    if ($null -ne $cmd -and $cmd.Source) { return $cmd.Source }
    foreach ($cand in @(
        (Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"),
        (Join-Path $env:ProgramFiles "Ollama\ollama.exe")
    )) {
        if (Test-Path $cand) { return $cand }
    }
    return ""
}

$env:PYTHONUTF8 = "1"

# Respect .env PERF_MODE if present; only fall back cleanly
if ($PerfMode) {
    $env:PERF_MODE = $PerfMode
} elseif (-not $env:PERF_MODE) {
    $EnvFile = Join-Path $ClusterDir ".env"
    $DotEnvMode = ""
    if (Test-Path $EnvFile) {
        $m = Select-String -Path $EnvFile -Pattern "^PERF_MODE=(.+)$" | Select-Object -First 1
        if ($null -ne $m) { $DotEnvMode = $m.Matches[0].Groups[1].Value.Trim() }
    }
    $env:PERF_MODE = if ($DotEnvMode) { $DotEnvMode } else { "work_safe" }
}

# Only enable Vulkan on non-NVIDIA (AMD Radeon) hardware; keep NVIDIA RTX/GTX on native CUDA
$HasNvidia = $null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
if ($HasNvidia) {
    Remove-Item Env:OLLAMA_VULKAN -ErrorAction SilentlyContinue
} else {
    $env:OLLAMA_VULKAN = "1"
}

$ServerAlive = $false
try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
    if ($resp.ok) { $ServerAlive = $true }
} catch {}

if (-not $ServerAlive) {
    # Clean up any orphaned TLS sidecar (:5003) left behind by an unclean previous shutdown
    try {
        $orphan5003 = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'tls_engine\.py\s+5003' }
        foreach ($op in $orphan5003) { Stop-Process -Id $op.ProcessId -Force -ErrorAction SilentlyContinue }
    } catch {}
    $PyInfo = Resolve-RealPython
    $PyExe = $PyInfo[0]
    $PyPrefix = $PyInfo[1]
    if (-not $PyExe) {
        Write-Host "[ERROR] Python 3.10+ not found on this PC. Run Install_Windows_App.bat to auto-install dependencies." -ForegroundColor Red
        Read-Host "Press Enter to close"
        exit 1
    }

    $OllamaUp = $false
    try {
        $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 2
        $OllamaUp = $true
    } catch {}
    $OllamaExe = Resolve-OllamaExe
    if (-not $OllamaUp -and $OllamaExe) {
        Write-Host "[1/2] Starting Ollama AI runtime ($(if ($HasNvidia) {'NVIDIA CUDA'} else {'Vulkan/CPU'}))..." -ForegroundColor Cyan
        Start-Process -FilePath $OllamaExe -ArgumentList "serve" -WindowStyle Hidden
        Start-Sleep -Seconds 2
    }

    Write-Host "[2/2] Starting J.A.R.V.I.S. Cluster Node on :$Port ($PyExe)..." -ForegroundColor Cyan
    $UviArgs = if ($PyPrefix) { "$PyPrefix -m uvicorn node:app --host 0.0.0.0 --port $Port" } else { "-m uvicorn node:app --host 0.0.0.0 --port $Port" }
    $SrvProc = Start-Process -FilePath $PyExe -ArgumentList $UviArgs -WorkingDirectory $ClusterDir -WindowStyle Hidden -RedirectStandardOutput $BootOut -RedirectStandardError $BootErr -PassThru

    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Milliseconds 600
        if ($SrvProc.HasExited) { break }
        try {
            $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
            if ($resp.ok) { $ServerAlive = $true; break }
        } catch {}
    }

    if (-not $ServerAlive) {
        Write-Host ""
        Write-Host "[ERROR] J.A.R.V.I.S. server failed to respond on http://127.0.0.1:$Port" -ForegroundColor Red
        if (Test-Path $BootErr) {
            Write-Host "--- logs\node_boot_err.log ---" -ForegroundColor Yellow
            Get-Content $BootErr -Tail 25
        }
        if (Test-Path $BootOut) {
            Write-Host "--- logs\node_boot.log ---" -ForegroundColor Yellow
            Get-Content $BootOut -Tail 15
        }
        Read-Host "Press Enter to exit"
        exit 1
    }
}

if ($NoBrowser) { exit 0 }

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
$Launched = $false
if ($AppExe) {
    try {
        Start-Process -FilePath $AppExe -ArgumentList "--app=$AppUrl", "--window-size=1480,920", "--user-data-dir=`"$ProfileDir`""
        $Launched = $true
    } catch {}
}
if (-not $Launched) {
    Start-Process $AppUrl
}
