<#
.SYNOPSIS
Cleanly uninstalls J.A.R.V.I.S. Scraper Cyber Command Windows shortcuts, Start Menu entry,
Windows Installed Apps registry key, and Task Scheduler boot task (preserving E:\ vault data).
#>
$AppTitle = "J.A.R.V.I.S. Cyber Command"
$DesktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "$AppTitle.lnk"
$StartMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) $AppTitle
if (Test-Path $DesktopLnk) { Remove-Item $DesktopLnk -Force }
if (Test-Path $StartMenuDir) { Remove-Item $StartMenuDir -Recurse -Force }
Remove-Item -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ScraperCyberCommand" -ErrorAction SilentlyContinue
try { Unregister-ScheduledTask -TaskName "ScraperP2PClusterNode" -Confirm:$false -ErrorAction SilentlyContinue } catch {}
Write-Host "Uninstalled '$AppTitle' cleanly (your scraped vault data & databases were preserved)." -ForegroundColor Green
