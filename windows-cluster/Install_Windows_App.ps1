<#
.SYNOPSIS
Installs J.A.R.V.I.S. Scraper Cyber Command as a native Windows Desktop App on THIS PC or ANY additional Windows PC/Laptop.
#>
param(
    [ValidateSet("Auto", "MainPC", "WorkerPC")]
    [string]$Mode = "Auto",
    [string]$CoordinatorUrl = "",
    [int]$NodeId = 0,
    [int]$Port = 8000,
    [string]$ApiKey = "scraper-p2p-secret-key",
    [string]$InstallDir = "",
    [switch]$UseCurrentDir,
    [switch]$SkipPip,
    [switch]$SkipVoice,
    [switch]$SkipMlTrainer,
    [switch]$RegisterBootTask,
    [switch]$LaunchApp
)
$ErrorActionPreference = "Stop"
$SourceClusterDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$SourceRootDir = Split-Path -Parent $SourceClusterDir

function Get-PrimaryLanIp {
    try {
        $ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object {
                $_.IPAddress -notlike "127.*" -and
                $_.IPAddress -notlike "169.254.*" -and
                $_.InterfaceAlias -notmatch "Loopback|vEthernet|WSL|Docker"
            } | Select-Object -First 1
        if ($ipObj -and $ipObj.IPAddress) { return $ipObj.IPAddress }
    } catch {}
    return "127.0.0.1"
}

$LanIp = Get-PrimaryLanIp
Write-Host "========================================================================" -ForegroundColor Cyan
Write-Host "  J.A.R.V.I.S. SCRAPER CYBER COMMAND // WINDOWS APP INSTALLER (LAN: $LanIp)" -ForegroundColor Cyan
Write-Host "========================================================================" -ForegroundColor Cyan

# Decide target directory
if ($UseCurrentDir) {
    $TargetClusterDir = $SourceClusterDir
    $TargetRootDir = $SourceRootDir
} else {
    if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Programs\ScraperCyberCommand" }
    $TargetRootDir = $InstallDir
    $TargetClusterDir = Join-Path $InstallDir "windows-cluster"
    if ($SourceClusterDir.TrimEnd("\") -ne $TargetClusterDir.TrimEnd("\")) {
        Write-Host "[1/6] Copying application files to $InstallDir ..." -ForegroundColor Cyan
        New-Item -ItemType Directory -Force -Path $TargetClusterDir | Out-Null
        foreach ($pat in @("*.py", "*.js", "*.bat", "*.ps1", "*.txt", "*.md", ".env.example")) {
            Copy-Item (Join-Path $SourceClusterDir $pat) -Destination $TargetClusterDir -ErrorAction SilentlyContinue -Force
        }
        foreach ($sub in @("static", "data", "models_voice")) {
            $sp = Join-Path $SourceClusterDir $sub
            if (Test-Path $sp) {
                $dp = Join-Path $TargetClusterDir $sub
                New-Item -ItemType Directory -Force -Path $dp | Out-Null
                Copy-Item "$sp\*" -Destination $dp -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
        foreach ($subDirName in @("server", "local-engine")) {
            $SrcSub = Join-Path $SourceRootDir $subDirName
            if (Test-Path (Join-Path $SrcSub "src")) {
                $DstSub = Join-Path $TargetRootDir $subDirName
                New-Item -ItemType Directory -Force -Path $DstSub | Out-Null
                Copy-Item (Join-Path $SrcSub "src") -Destination (Join-Path $DstSub "src") -Recurse -Force
                if (Test-Path (Join-Path $SrcSub "data")) {
                    Copy-Item (Join-Path $SrcSub "data") -Destination (Join-Path $DstSub "data") -Recurse -Force
                }
                if (Test-Path (Join-Path $SrcSub "package.json")) {
                    Copy-Item (Join-Path $SrcSub "package.json") -Destination $DstSub -Force
                }
            }
        }
    }
}

Set-Location $TargetClusterDir

# Mode selection when interactive
if ($Mode -eq "Auto") {
    $ExistingEnv = Join-Path $TargetClusterDir ".env"
    if (Test-Path $ExistingEnv) {
        $Mode = "MainPC"
    } else {
        Write-Host ""
        Write-Host "Select PC Role:" -ForegroundColor Yellow
        Write-Host "  [1] Main PC (Coordinator + Vault - NODE_ID=1)"
        Write-Host "  [2] Additional Worker PC / Laptop joining Main PC on Wi-Fi/LAN"
        $ans = Read-Host "Enter 1 or 2 (Default: 1)"
        if ($ans -eq "2") {
            $Mode = "WorkerPC"
            if (-not $CoordinatorUrl) {
                $ipIn = Read-Host "Enter Main PC LAN IP or URL (leave blank to auto-detect on Wi-Fi)"
                if ($ipIn) {
                    $CoordinatorUrl = if ($ipIn -match "^https?://") { $ipIn } else { "http://${ipIn}:8000" }
                }
            }
            if ($NodeId -le 0) {
                $nidIn = Read-Host "Enter Node ID for this PC (e.g. 2, 3, 4; 0 = Auto)"
                if ($nidIn -match "^\d+$") { $NodeId = [int]$nidIn }
            }
        } else {
            $Mode = "MainPC"
        }
    }
}

# Python + Voice + Node engine deps
if (-not $SkipPip) {
    Write-Host "[2/6] Installing Python Cluster dependencies..." -ForegroundColor Cyan
    python -m pip install --prefer-binary -r (Join-Path $TargetClusterDir "requirements.txt")
    if (-not $SkipVoice) {
        Write-Host "[2B/6] Ensuring Kokoro ONNX + faster-whisper voice libraries & offline voice models..." -ForegroundColor Cyan
        python -m pip install --prefer-binary kokoro-onnx faster-whisper soundfile
        try {
            python -c "from voice_engine import ensure_kokoro_assets; ensure_kokoro_assets()" 2>$null
        } catch {}
    }
}

foreach ($pkgSub in @("server", "local-engine")) {
    $PkgDir = Join-Path $TargetRootDir $pkgSub
    if ((Test-Path (Join-Path $PkgDir "package.json")) -and -not (Test-Path (Join-Path $PkgDir "node_modules"))) {
        if (Get-Command npm -ErrorAction SilentlyContinue) {
            Write-Host "[3/6] Installing Node scraper packages in $PkgDir ..." -ForegroundColor Cyan
            Push-Location $PkgDir
            npm install --omit=dev
            Pop-Location
        }
    }
}
Write-Host "[3/6] Node scraper packages verified." -ForegroundColor Green

# Auto-provision GPU/QLoRA ML Training venv automatically inside Windows App Setup
$MlVenvPy = Join-Path $TargetClusterDir ".ml_venv\Scripts\python.exe"
$SetupMlPs1 = Join-Path $TargetClusterDir "setup_ml_trainer.ps1"
if ((-not $SkipMlTrainer) -and (Test-Path $SetupMlPs1) -and (-not (Test-Path $MlVenvPy))) {
    Write-Host "[3B/6] Auto-configuring GPU/QLoRA ML Training Runtime (.ml_venv)..." -ForegroundColor Cyan
    try {
        & $SetupMlPs1
    } catch {
        Write-Host "[Note] ML trainer setup skipped/deferred (you can re-run later): $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

# Check Ollama local AI runtime cleanly without failing install
if (Get-Command ollama -ErrorAction SilentlyContinue) {
    $HasModels = (ollama list 2>$null | Out-String)
    $HasNvidia = $null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
    $PreferredModel = if ($Mode -eq "MainPC" -and (-not $HasNvidia)) { "qwen2.5:7b" } else { "qwen2.5:1.5b" }
    if ($HasModels -and ($HasModels -notmatch [regex]::Escape($PreferredModel))) {
        Write-Host "[3C/6] Pulling default local AI brain ($PreferredModel) for Ollama..." -ForegroundColor Cyan
        try { ollama pull $PreferredModel } catch {}
    }
}

# Configure .env cleanly (ensure real LAN IP so Worker PCs can always connect back!)
Write-Host "[4/6] Configuring node identity (.env -> LAN http://${LanIp}:$Port)..." -ForegroundColor Cyan
if ($Mode -eq "MainPC") {
    $envPath = Join-Path $TargetClusterDir ".env"
    if (Test-Path $envPath) {
        $lines = Get-Content $envPath -Encoding UTF8
        $updated = @()
        $sawUrl = $false
        foreach ($ln in $lines) {
            if ($ln -match "^NODE_URL=http://127\.0\.0\.1:") {
                $updated += "NODE_URL=http://${LanIp}:$Port"
                $sawUrl = $true
            } elseif ($ln -match "^NODE_URL=") {
                $updated += $ln
                $sawUrl = $true
            } else {
                $updated += $ln
            }
        }
        if (-not $sawUrl) { $updated = @("NODE_ID=1", "NODE_URL=http://${LanIp}:$Port") + $updated }
        Set-Content -Path $envPath -Value $updated -Encoding UTF8
    } else {
        python (Join-Path $TargetClusterDir "bootstrap_node.py") --node-id 1 --port $Port --api-key $ApiKey
    }
} else {
    $bootArgs = @((Join-Path $TargetClusterDir "bootstrap_node.py"), "--port", "$Port", "--api-key", "$ApiKey")
    if ($CoordinatorUrl) { $bootArgs += @("--coordinator-url", "$CoordinatorUrl") }
    if ($NodeId -gt 0) { $bootArgs += @("--node-id", "$NodeId") }
    python @bootArgs
}

# Windows Shortcuts, Start Menu, Uninstall Registry, Firewall, Boot Task
Write-Host "[5/6] Creating Desktop App, Start Menu & Windows Installed Apps entry..." -ForegroundColor Cyan
$Wsh = New-Object -ComObject WScript.Shell
$AppTitle = "J.A.R.V.I.S. Cyber Command"
$LauncherPs1 = Join-Path $TargetClusterDir "Start_Desktop_App.ps1"
$UninstallPs1 = Join-Path $TargetClusterDir "Uninstall_Windows_App.ps1"

$ShortcutTargets = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "$AppTitle.lnk")
)
$StartMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) $AppTitle
New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$ShortcutTargets += (Join-Path $StartMenuDir "$AppTitle.lnk")

foreach ($lnkPath in $ShortcutTargets) {
    $sc = $Wsh.CreateShortcut($lnkPath)
    $sc.TargetPath = "powershell.exe"
    $sc.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$LauncherPs1`""
    $sc.WorkingDirectory = $TargetClusterDir
    $sc.Description = "J.A.R.V.I.S. AI-Assisted Multi-PC P2P Scraper Desktop App"
    $sc.IconLocation = "$env:SystemRoot\System32\SHELL32.dll,14"
    $sc.Save()
}

# Register per-user Installed Apps entry (no Admin required)
$RegPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ScraperCyberCommand"
New-Item -Path $RegPath -Force | Out-Null
Set-ItemProperty -Path $RegPath -Name "DisplayName" -Value $AppTitle
Set-ItemProperty -Path $RegPath -Name "DisplayVersion" -Value "2.0.0"
Set-ItemProperty -Path $RegPath -Name "Publisher" -Value "Torislove Scraper Systems"
Set-ItemProperty -Path $RegPath -Name "InstallLocation" -Value $TargetClusterDir
Set-ItemProperty -Path $RegPath -Name "DisplayIcon" -Value "$env:SystemRoot\System32\SHELL32.dll,14"
Set-ItemProperty -Path $RegPath -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$UninstallPs1`""
Set-ItemProperty -Path $RegPath -Name "NoModify" -Value 1 -Type DWord
Set-ItemProperty -Path $RegPath -Name "NoRepair" -Value 1 -Type DWord

# Admin-only tasks (Firewall + Task Scheduler Boot/Wake) — graceful skip if not elevated
$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($IsAdmin) {
    foreach ($rule in @(
        @{ Name = "ScraperCluster_UI_$Port"; Proto = "TCP"; Port = $Port },
        @{ Name = "ScraperCluster_TLS_5003"; Proto = "TCP"; Port = 5003 },
        @{ Name = "ScraperCluster_WiFi_49152"; Proto = "UDP"; Port = 49152 }
    )) {
        if (-not (Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue)) {
            New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Protocol $rule.Proto -LocalPort $rule.Port -Action Allow | Out-Null
        }
    }
    if ($RegisterBootTask) {
        $BatPath = Join-Path $TargetClusterDir "start_node.bat"
        $Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$BatPath`"" -WorkingDirectory $TargetClusterDir
        $BootTrigger = New-ScheduledTaskTrigger -AtStartup
        $LogonTrigger = New-ScheduledTaskTrigger -AtLogOn
        $Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
        $Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
        Register-ScheduledTask -TaskName "ScraperP2PClusterNode" -Action $Action -Trigger @($BootTrigger, $LogonTrigger) -Settings $Settings -Principal $Principal -Force | Out-Null
    }
} else {
    Write-Host "[Note] Run as Administrator if you want automatic Windows Firewall & Boot-Task rules." -ForegroundColor Yellow
}

Write-Host "[6/6] Installed '$AppTitle' cleanly! Shortcut on Desktop & Start Menu + Windows Installed Apps." -ForegroundColor Green
if ($LaunchApp) {
    & $LauncherPs1 -Port $Port
}
