<#
.SYNOPSIS
Installs firewall rules, dependencies, and optional Windows Task Scheduler auto-boot
for one Scraper P2P Windows cluster node (Run as Administrator on each of your 3 PCs + 1 Laptop).
#>
param(
  [int]$NodeId = 1,
  [int]$Port = 8000,
  [switch]$RegisterBootTask
)

$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $AppDir

Write-Host "[1/4] Installing Python dependencies..." -ForegroundColor Cyan
python -m pip install -r requirements.txt

Write-Host "[2/4] Ensuring .env exists..." -ForegroundColor Cyan
if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "Created .env from .env.example — edit NODE_ID, NODE_URL, PEERS, and API_KEY before starting!" -ForegroundColor Yellow
}

Write-Host "[3/4] Opening Windows Firewall port $Port/TCP for LAN & Tailscale peers..." -ForegroundColor Cyan
$RuleName = "ScraperClusterNode_$Port"
if (-not (Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
  Write-Host "Firewall rule '$RuleName' created." -ForegroundColor Green
} else {
  Write-Host "Firewall rule '$RuleName' already exists." -ForegroundColor Gray
}

if ($RegisterBootTask) {
  Write-Host "[4/4] Registering Task Scheduler auto-start at boot (SYSTEM)..." -ForegroundColor Cyan
  $TaskName = "ScraperP2PClusterNode$NodeId"
  $BatPath = Join-Path $AppDir "start_node.bat"
  $Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$BatPath`"" -WorkingDirectory $AppDir
  $Trigger = New-ScheduledTaskTrigger -AtStartup
  $Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
  $Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Force | Out-Null
  Write-Host "Scheduled Task '$TaskName' registered cleanly (runs at boot + auto-restarts on failure)." -ForegroundColor Green
} else {
  Write-Host "[4/4] Skipped boot task registration (pass -RegisterBootTask as Admin to install)." -ForegroundColor Yellow
}

Write-Host "Done! Open http://localhost:$Port once node.py is running." -ForegroundColor Green
