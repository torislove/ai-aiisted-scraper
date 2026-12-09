<#
.SYNOPSIS
1-Click Zero-Touch Windows Installer for Scraper Cyber Command P2P Cluster.
Auto-discovers Wi-Fi coordinator & MAC addresses, downloads dependencies + small cool LLM,
opens firewall ports (8000, 5003, 49152/udp), registers Boot + Wake tasks, creates a Desktop
App shortcut, and optionally launches the borderless desktop Cyber Command HUD.
#>
param(
  [string]$CoordinatorUrl = "",
  [int]$NodeId = 0,
  [int]$Port = 8000,
  [string]$ApiKey = "scraper-p2p-secret-key",
  [switch]$RegisterBootTask,
  [switch]$PullModels,
  [switch]$LaunchApp
)

$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $AppDir

Write-Host "[1/6] Installing Python Cluster + Vector dependencies..." -ForegroundColor Cyan
python -m pip install -r requirements.txt

Write-Host "[2/6] Scanning Wi-Fi, detecting NIC MAC + GPU (NVIDIA/AMD/Laptop) & generating .env..." -ForegroundColor Cyan
$bootArgs = @("bootstrap_node.py", "--port", "$Port", "--api-key", "$ApiKey")
if ($CoordinatorUrl) { $bootArgs += @("--coordinator-url", "$CoordinatorUrl") }
if ($NodeId -gt 0) { $bootArgs += @("--node-id", "$NodeId") }
if ($PullModels) { $bootArgs += "--pull-models" }
python @bootArgs

Write-Host "[3/6] Opening Windows Firewall ports ($Port/TCP, 5003/TCP, 49152/UDP)..." -ForegroundColor Cyan
foreach ($rule in @(
  @{ Name = "ScraperCluster_UI_$Port"; Proto = "TCP"; Port = $Port },
  @{ Name = "ScraperCluster_TLS_5003"; Proto = "TCP"; Port = 5003 },
  @{ Name = "ScraperCluster_WiFi_49152"; Proto = "UDP"; Port = 49152 }
)) {
  if (-not (Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Protocol $rule.Proto -LocalPort $rule.Port -Action Allow | Out-Null
  }
}

Write-Host "[4/6] Creating Desktop App shortcut 'Scraper Cyber Command'..." -ForegroundColor Cyan
try {
  $Wsh = New-Object -ComObject WScript.Shell
  $Desktop = [Environment]::GetFolderPath("Desktop")
  $Sc = $Wsh.CreateShortcut((Join-Path $Desktop "Scraper Cyber Command.lnk"))
  $Sc.TargetPath = Join-Path $AppDir "launch_desktop_app.bat"
  $Sc.WorkingDirectory = $AppDir
  $Sc.Description = "Scraper 3D Globe Multi-PC & Mobile P2P Cyber Command Center"
  $Sc.Save()
} catch {
  Write-Host "Shortcut note: $_" -ForegroundColor Yellow
}

if ($RegisterBootTask) {
  Write-Host "[5/6] Registering Boot + Laptop Wake Task Scheduler service..." -ForegroundColor Cyan
  $TaskName = "ScraperP2PClusterNode"
  $BatPath = Join-Path $AppDir "start_node.bat"
  $Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$BatPath`"" -WorkingDirectory $AppDir
  $BootTrigger = New-ScheduledTaskTrigger -AtStartup
  $LogonTrigger = New-ScheduledTaskTrigger -AtLogOn
  $Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
  $Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger @($BootTrigger, $LogonTrigger) -Settings $Settings -Principal $Principal -Force | Out-Null
}

if ($LaunchApp) {
  Write-Host "[6/6] Launching Scraper Cyber Command Desktop App..." -ForegroundColor Green
  Start-Process (Join-Path $AppDir "launch_desktop_app.bat")
} else {
  Write-Host "[6/6] Setup complete! Double-click 'Scraper Cyber Command' on your Desktop anytime." -ForegroundColor Green
}
