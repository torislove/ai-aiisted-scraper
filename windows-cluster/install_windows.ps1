<#
.SYNOPSIS
Zero-touch Windows Installer for any PC or Laptop joining the Scraper P2P Cluster.
Downloads dependencies, detects NVIDIA/AMD/CPU GPU, pulls small cool LLM, opens firewall,
and registers Boot + Resume-from-Sleep Task Scheduler auto-connect.
#>
param(
  [string]$CoordinatorUrl = "",
  [int]$NodeId = 0,
  [int]$Port = 8000,
  [string]$ApiKey = "scraper-p2p-secret-key",
  [switch]$RegisterBootTask,
  [switch]$PullModels
)

$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $AppDir

Write-Host "[1/5] Installing Python cluster + Vector DB packages..." -ForegroundColor Cyan
python -m pip install -r requirements.txt

Write-Host "[2/5] Auto-detecting CPU / GPU (NVIDIA / AMD / Laptop) & generating .env..." -ForegroundColor Cyan
$bootArgs = @("bootstrap_node.py", "--port", "$Port", "--api-key", "$ApiKey")
if ($CoordinatorUrl) { $bootArgs += @("--coordinator-url", "$CoordinatorUrl") }
if ($NodeId -gt 0) { $bootArgs += @("--node-id", "$NodeId") }
if ($PullModels) { $bootArgs += "--pull-models" }
python @bootArgs

Write-Host "[3/5] Opening Windows Firewall ports $Port & 5003..." -ForegroundColor Cyan
foreach ($p in @($Port, 5003)) {
  $RuleName = "ScraperClusterNode_$p"
  if (-not (Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Protocol TCP -LocalPort $p -Action Allow | Out-Null
  }
}

if ($RegisterBootTask) {
  Write-Host "[4/5] Registering Boot + Laptop Wake-Reconnect Task Scheduler job..." -ForegroundColor Cyan
  $TaskName = "ScraperP2PClusterNode"
  $BatPath = Join-Path $AppDir "start_node.bat"
  $Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$BatPath`"" -WorkingDirectory $AppDir
  $BootTrigger = New-ScheduledTaskTrigger -AtStartup
  $LogonTrigger = New-ScheduledTaskTrigger -AtLogOn
  $Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
  $Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger @($BootTrigger, $LogonTrigger) -Settings $Settings -Principal $Principal -Force | Out-Null
  Write-Host "Task '$TaskName' registered cleanly (auto-starts at boot + reconnects on wake/logon)." -ForegroundColor Green
} else {
  Write-Host "[4/5] Skipped Task Scheduler registration (pass -RegisterBootTask as Admin to install)." -ForegroundColor Yellow
}

Write-Host "[5/5] Ready! Start node via .\start_node.bat and open http://localhost:$Port" -ForegroundColor Green
