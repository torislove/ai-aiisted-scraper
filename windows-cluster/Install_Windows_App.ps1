<#
.SYNOPSIS
All-in-One Hardware-Adaptive Windows App Installer for J.A.R.V.I.S. Scraper Cyber Command.
Probes CPU, RAM, Battery/Laptop status, and NVIDIA CUDA / AMD Vulkan / Integrated GPUs cleanly,
configures exact hardware-matched models and scraping capacity, joins your Main PC automatically
over Wi-Fi UDP + LAN TCP scan, opens J.A.R.V.I.S. immediately (< 5s), and detaches heavy
2.5 GB CUDA QLoRA setup in the background on eligible RTX 5.5GB+ machines.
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
        if ($null -ne $ipObj -and $ipObj.IPAddress) { return $ipObj.IPAddress }
    } catch {}
    return "127.0.0.1"
}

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

function Invoke-Py {
    param([string[]]$PyInfo, [string[]]$ScriptArgs)
    if ($PyInfo[1]) {
        & $PyInfo[0] $PyInfo[1] @ScriptArgs
    } else {
        & $PyInfo[0] @ScriptArgs
    }
}

function Get-MachineHardwareProfile {
    $cpuName = "CPU"
    try {
        $regCpu = (Get-ItemProperty "HKLM:\HARDWARE\DESCRIPTION\System\CentralProcessor\0" -ErrorAction SilentlyContinue).ProcessorNameString
        if ($regCpu) { $cpuName = ($regCpu -replace "\s+", " ").Trim() }
    } catch {}
    $ramGb = 8.0
    try {
        $cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
        if ($null -ne $cs -and $cs.TotalPhysicalMemory) {
            $ramGb = [math]::Round([double]$cs.TotalPhysicalMemory / 1GB, 1)
        }
    } catch {}
    $isLaptop = $null -ne (Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue)
    $gpuVendor = "cpu"
    $gpuName = "Integrated / CPU"
    $gpuVramGb = 0.0

    if ($null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
        try {
            $nvOut = (nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
            if ($nvOut -and ($nvOut -match "^(.+),\s*(\d+)")) {
                $gpuVendor = "nvidia"
                $gpuName = $Matches[1].Trim()
                $gpuVramGb = [math]::Round(([double]$Matches[2]) / 1024.0, 2)
            }
        } catch {}
    }
    if ($gpuVendor -eq "cpu") {
        try {
            $gpus = Get-ChildItem "HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}" -ErrorAction SilentlyContinue | ForEach-Object {
                $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
                if ($null -ne $p -and $p.DriverDesc -and ($p.DriverDesc -notmatch "Microsoft Basic|Virtual")) {
                    $vb = if ($p."HardwareInformation.qwMemorySize") { [double]$p."HardwareInformation.qwMemorySize" } else { 0.0 }
                    [PSCustomObject]@{ Name = [string]$p.DriverDesc; VramGb = [math]::Round($vb / 1GB, 2) }
                }
            } | Sort-Object -Property VramGb -Descending | Select-Object -First 1
            if ($null -ne $gpus) {
                $gpuName = $gpus.Name
                $gpuVramGb = $gpus.VramGb
                if ($gpuName -match "NVIDIA|RTX|GTX|GeForce") { $gpuVendor = "nvidia" }
                elseif ($gpuName -match "Radeon|AMD|RX ") { $gpuVendor = "amd" }
            }
        } catch {}
    }

    return [PSCustomObject]@{
        CpuName = $cpuName
        RamGb = $ramGb
        IsLaptop = $isLaptop
        GpuVendor = $gpuVendor
        GpuName = $gpuName
        GpuVramGb = $gpuVramGb
    }
}

$LanIp = Get-PrimaryLanIp
$Hw = Get-MachineHardwareProfile
Write-Host "========================================================================" -ForegroundColor Cyan
Write-Host "  J.A.R.V.I.S. SCRAPER CYBER COMMAND // HARDWARE-ADAPTIVE INSTALLER" -ForegroundColor Cyan
Write-Host "  LAN: $LanIp | CPU: $($Hw.CpuName)" -ForegroundColor Gray
Write-Host "  RAM: $($Hw.RamGb) GB | GPU: $($Hw.GpuName) ($($Hw.GpuVramGb) GB $($Hw.GpuVendor.ToUpper())) | Class: $(if ($Hw.IsLaptop) {'Laptop'} else {'Desktop'})" -ForegroundColor Gray
Write-Host "========================================================================" -ForegroundColor Cyan

# Ensure Python & Node exist on brand-new machines automatically via winget
$PyInfo = Resolve-RealPython
if (-not $PyInfo[0]) {
    if ($null -ne (Get-Command winget -ErrorAction SilentlyContinue)) {
        Write-Host "[0/6] Installing Python 3.11 via winget..." -ForegroundColor Yellow
        winget install --id Python.Python.3.11 -e --silent --accept-package-agreements --accept-source-agreements
        $env:PATH = "$env:LOCALAPPDATA\Programs\Python\Python311;$env:LOCALAPPDATA\Programs\Python\Python311\Scripts;$env:PATH"
        $PyInfo = Resolve-RealPython
    }
    if (-not $PyInfo[0]) {
        throw "Python 3.10+ not found. Please install Python 3.11 from python.org and re-run."
    }
}
if (($null -eq (Get-Command npm -ErrorAction SilentlyContinue)) -and ($null -ne (Get-Command winget -ErrorAction SilentlyContinue))) {
    Write-Host "[0B/6] Installing Node.js LTS via winget..." -ForegroundColor Yellow
    winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
    $env:PATH = "$env:ProgramFiles\nodejs;$env:PATH"
}
if (($null -eq (Get-Command git -ErrorAction SilentlyContinue)) -and ($null -ne (Get-Command winget -ErrorAction SilentlyContinue))) {
    Write-Host "[0C/6] Installing Git via winget..." -ForegroundColor Yellow
    winget install --id Git.Git -e --silent --accept-package-agreements --accept-source-agreements
    $env:PATH = "$env:ProgramFiles\Git\cmd;$env:PATH"
}
$OllamaExe = Resolve-OllamaExe
if (-not $OllamaExe) {
    Write-Host "[0D/6] Ollama not found -> Auto-installing Ollama AI Runtime..." -ForegroundColor Yellow
    if ($null -ne (Get-Command winget -ErrorAction SilentlyContinue)) {
        try {
            winget install --id Ollama.Ollama -e --silent --accept-package-agreements --accept-source-agreements
        } catch {}
        $OllamaExe = Resolve-OllamaExe
    }
    if (-not $OllamaExe) {
        try {
            $OllamaInstaller = Join-Path $env:TEMP "OllamaSetup.exe"
            Write-Host "  Downloading OllamaSetup.exe directly..." -ForegroundColor Cyan
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -Uri "https://ollama.com/download/OllamaSetup.exe" -OutFile $OllamaInstaller -UseBasicParsing -TimeoutSec 180
            if (Test-Path $OllamaInstaller) {
                Start-Process -FilePath $OllamaInstaller -ArgumentList "/VERYSILENT", "/NORESTART" -Wait
                Remove-Item $OllamaInstaller -Force -ErrorAction SilentlyContinue
            }
        } catch {
            Write-Host "  [WARN] Ollama auto-download deferred ($($_.Exception.Message))." -ForegroundColor Yellow
        }
        $OllamaExe = Resolve-OllamaExe
    }
    if ($OllamaExe) {
        $OllamaDir = Split-Path -Parent $OllamaExe
        if ($env:PATH -notlike "*$OllamaDir*") { $env:PATH = "$OllamaDir;$env:PATH" }
        try {
            $uPath = [Environment]::GetEnvironmentVariable("Path", "User")
            if ($uPath -notlike "*$OllamaDir*") {
                [Environment]::SetEnvironmentVariable("Path", "$uPath;$OllamaDir", "User")
            }
        } catch {}
    }
}

# Decide target installation folder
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
                if (Test-Path (Join-Path $SrcSub "python")) {
                    Copy-Item (Join-Path $SrcSub "python") -Destination (Join-Path $DstSub "python") -Recurse -Force
                }
                if (Test-Path (Join-Path $SrcSub "package.json")) {
                    Copy-Item (Join-Path $SrcSub "package.json") -Destination $DstSub -Force
                }
            }
        }
    }
}

Set-Location $TargetClusterDir
$LogDir = Join-Path $TargetClusterDir "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# Python + Voice + Node engine deps BEFORE bootstrap_node (needs httpx/psutil)
if (-not $SkipPip) {
    Write-Host "[2/6] Installing Python Cluster dependencies ($($PyInfo[0]))..." -ForegroundColor Cyan
    Invoke-Py -PyInfo $PyInfo -ScriptArgs @("-m", "pip", "install", "--prefer-binary", "-r", (Join-Path $TargetClusterDir "requirements.txt"))
    if (-not $SkipVoice -and $Hw.RamGb -ge 7.5) {
        Write-Host "[2B/6] Installing Kokoro ONNX + faster-whisper Voice Engine..." -ForegroundColor Cyan
        Invoke-Py -PyInfo $PyInfo -ScriptArgs @("-m", "pip", "install", "--prefer-binary", "kokoro-onnx", "faster-whisper", "soundfile")
        try {
            Invoke-Py -PyInfo $PyInfo -ScriptArgs @("-c", "from voice_engine import ensure_kokoro_assets; r = ensure_kokoro_assets(); print('[VOICE]', r)")
        } catch {
            Write-Host "  [WARN] Kokoro voice weights deferred (offline or busy); will auto-fetch on first speech." -ForegroundColor Yellow
        }
    }
}

foreach ($pkgSub in @("server", "local-engine")) {
    $PkgDir = Join-Path $TargetRootDir $pkgSub
    if ((Test-Path (Join-Path $PkgDir "package.json")) -and -not (Test-Path (Join-Path $PkgDir "node_modules"))) {
        if ($null -ne (Get-Command npm -ErrorAction SilentlyContinue)) {
            Write-Host "[3/6] Installing Node scraper packages in $PkgDir ..." -ForegroundColor Cyan
            Push-Location $PkgDir
            npm install --omit=dev
            Pop-Location
        }
    }
}
Write-Host "[3/6] Node scraper packages ready." -ForegroundColor Green

# Smart Coordinator Auto-Detection for Mode = Auto
if ($Mode -eq "Auto") {
    $ExistingEnv = Join-Path $TargetClusterDir ".env"
    if (Test-Path $ExistingEnv) {
        $mId = Select-String -Path $ExistingEnv -Pattern "^NODE_ID=(\d+)" | Select-Object -First 1
        $Mode = if ($null -ne $mId -and [int]$mId.Matches[0].Groups[1].Value -eq 1) { "MainPC" } else { "WorkerPC" }
    } else {
        Write-Host "[4A/6] Scanning Wi-Fi & LAN subnet for existing Main Coordinator PC..." -ForegroundColor Cyan
        $FoundHub = ""
        try {
            $FoundHub = (Invoke-Py -PyInfo $PyInfo -ScriptArgs @("-c", "from bootstrap_node import sniff_wifi_coordinator, scan_lan_for_coordinator; from discovery import detect_lan_ip_and_mac; ip,_=detect_lan_ip_and_mac(); h=sniff_wifi_coordinator(2.5) or scan_lan_for_coordinator(ip, $Port, 2.0); print(h)") | Out-String).Trim()
        } catch {}

        if ($FoundHub) {
            Write-Host "  [AUTO-DETECTED] Active Cluster Coordinator found at: $FoundHub" -ForegroundColor Green
            $CoordinatorUrl = $FoundHub
            $Mode = "WorkerPC"
        } else {
            Write-Host ""
            Write-Host "No existing cluster detected on Wi-Fi/LAN right now." -ForegroundColor Yellow
            Write-Host "  [1] Main PC (Coordinator + Storage Vault - NODE_ID=1)"
            Write-Host "  [2] Join Another PC manually by LAN IP (e.g. 192.168.1.9)"
            $ans = Read-Host "Enter 1 or 2 (Default: 1)"
            if ($ans -eq "2") {
                $Mode = "WorkerPC"
                $ipIn = Read-Host "Enter Main PC LAN IP or URL (e.g. 192.168.1.9)"
                if ($ipIn) {
                    $CoordinatorUrl = if ($ipIn -match "^https?://") { $ipIn } else { "http://${ipIn}:$Port" }
                }
            } else {
                $Mode = "MainPC"
            }
        }
    }
}

# Hardware-matched Ollama daemon warm & model pull (CUDA on NVIDIA vs Vulkan on AMD)
if ($Hw.GpuVendor -eq "nvidia") {
    Remove-Item Env:OLLAMA_VULKAN -ErrorAction SilentlyContinue
} elseif ($Hw.GpuVendor -eq "amd") {
    $env:OLLAMA_VULKAN = "1"
}
$OllamaExe = Resolve-OllamaExe
if ($OllamaExe) {
    $OllamaUp = $false
    try { $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 2; $OllamaUp = $true } catch {}
    if (-not $OllamaUp) {
        Start-Process -FilePath $OllamaExe -ArgumentList "serve" -WindowStyle Hidden
        for ($ow = 0; $ow -lt 15; $ow++) {
            Start-Sleep -Seconds 1
            try { $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 2; $OllamaUp = $true; break } catch {}
        }
    }
}

# Configure hardware-adapted .env via bootstrap_node (unless preserving MainPC .env)
Write-Host "[4/6] Writing hardware-tailored node profile (.env -> LAN http://${LanIp}:$Port)..." -ForegroundColor Cyan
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
        [System.IO.File]::WriteAllLines($envPath, $updated, (New-Object System.Text.UTF8Encoding $false))
    } else {
        Invoke-Py -PyInfo $PyInfo -ScriptArgs @((Join-Path $TargetClusterDir "bootstrap_node.py"), "--node-id", "1", "--port", "$Port", "--api-key", $ApiKey, "--pull-models")
    }
} else {
    $bootArgs = @((Join-Path $TargetClusterDir "bootstrap_node.py"), "--port", "$Port", "--api-key", $ApiKey, "--pull-models")
    if ($CoordinatorUrl) { $bootArgs += @("--coordinator-url", "$CoordinatorUrl") }
    if ($NodeId -gt 0) { $bootArgs += @("--node-id", "$NodeId") }
    Invoke-Py -PyInfo $PyInfo -ScriptArgs $bootArgs
}

# Shortcuts, Start Menu, Windows Installed Apps registry, Firewall, Boot Task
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
    $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$LauncherPs1`""
    $sc.WorkingDirectory = $TargetClusterDir
    $sc.Description = "J.A.R.V.I.S. AI-Assisted Multi-PC P2P Scraper Desktop App"
    $sc.IconLocation = "$env:SystemRoot\System32\SHELL32.dll,14"
    $sc.Save()
}

$RegPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ScraperCyberCommand"
New-Item -Path $RegPath -Force | Out-Null
Set-ItemProperty -Path $RegPath -Name "DisplayName" -Value $AppTitle
Set-ItemProperty -Path $RegPath -Name "DisplayVersion" -Value "2.1.0"
Set-ItemProperty -Path $RegPath -Name "Publisher" -Value "Torislove Scraper Systems"
Set-ItemProperty -Path $RegPath -Name "InstallLocation" -Value $TargetClusterDir
Set-ItemProperty -Path $RegPath -Name "DisplayIcon" -Value "$env:SystemRoot\System32\SHELL32.dll,14"
Set-ItemProperty -Path $RegPath -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$UninstallPs1`""
Set-ItemProperty -Path $RegPath -Name "NoModify" -Value 1 -Type DWord
Set-ItemProperty -Path $RegPath -Name "NoRepair" -Value 1 -Type DWord

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($IsAdmin) {
    foreach ($rule in @(
        @{ Name = "ScraperCluster_UI_$Port"; Proto = "TCP"; Port = $Port },
        @{ Name = "ScraperCluster_TLS_5003"; Proto = "TCP"; Port = 5003 },
        @{ Name = "ScraperCluster_WiFi_49152"; Proto = "UDP"; Port = 49152 }
    )) {
        if (-not (Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue)) {
            New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Protocol $rule.Proto -LocalPort $rule.Port -Profile Any -Action Allow | Out-Null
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
    $HasFw = $null -ne (Get-NetFirewallRule -DisplayName "ScraperCluster_UI_$Port" -ErrorAction SilentlyContinue)
    $FwBat = Join-Path $TargetClusterDir "Allow_Cluster_Firewall.bat"
    if ((-not $HasFw) -and (-not $UseCurrentDir) -and (Test-Path $FwBat)) {
        Write-Host "[Firewall] Requesting UAC permission once to open LAN/Wi-Fi ports ($Port, 5003, 49152)..." -ForegroundColor Yellow
        try {
            Start-Process -FilePath "cmd.exe" -ArgumentList "/c netsh advfirewall firewall add rule name=ScraperCluster_UI_$Port dir=in action=allow protocol=TCP localport=$Port profile=any & netsh advfirewall firewall add rule name=ScraperCluster_TLS_5003 dir=in action=allow protocol=TCP localport=5003 profile=any & netsh advfirewall firewall add rule name=ScraperCluster_WiFi_49152 dir=in action=allow protocol=UDP localport=49152 profile=any" -Verb RunAs -Wait
        } catch {
            Write-Host "[Note] Run $FwBat as Administrator anytime to open LAN port $Port." -ForegroundColor Yellow
        }
    } elseif (-not $HasFw) {
        Write-Host "[Note] Run Allow_Cluster_Firewall.bat as Administrator so Worker PCs can reach port $Port over Wi-Fi." -ForegroundColor Yellow
    }
}

# Launch J.A.R.V.I.S. UI IMMEDIATELY first (< 5s), then spawn heavy CUDA QLoRA setup in background on RTX >= 5.5GB!
Write-Host "[6/6] Installed '$AppTitle' cleanly! Opening J.A.R.V.I.S. now..." -ForegroundColor Green
if ($LaunchApp) {
    & $LauncherPs1 -Port $Port
}

$MlVenvPy = Join-Path $TargetClusterDir ".ml_venv\Scripts\python.exe"
$SetupMlPs1 = Join-Path $TargetClusterDir "setup_ml_trainer.ps1"
$EligibleCudaTrainer = ($Hw.GpuVendor -eq "nvidia" -and $Hw.GpuVramGb -ge 5.5 -and (-not $Hw.IsLaptop))
if ((-not $SkipMlTrainer) -and $EligibleCudaTrainer -and (Test-Path $SetupMlPs1) -and (-not (Test-Path $MlVenvPy))) {
    $MlLog = Join-Path $LogDir "ml_setup.log"
    Write-Host "[BG-ML] Eligible NVIDIA CUDA trainer ($($Hw.GpuName) $($Hw.GpuVramGb) GB) detected -> installing QLoRA stack in background ($MlLog)..." -ForegroundColor Cyan
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -Command `"& '$SetupMlPs1' *>> '$MlLog'`"" -WorkingDirectory $TargetClusterDir -WindowStyle Minimized
}
