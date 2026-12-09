@echo off
title J.A.R.V.I.S. Cluster Windows Firewall Setup
>nul 2>&1 "%SYSTEMROOT%\system32\cacert.exe"
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges to open Cluster Wi-Fi ports 8000, 5003, and 49152...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
echo [Firewall] Opening TCP 8000 (P2P UI/API), TCP 5003 (TLS Sidecar), and UDP 49152 (Wi-Fi Discovery)...
netsh advfirewall firewall delete rule name="ScraperCluster_UI_8000" >nul 2>&1
netsh advfirewall firewall delete rule name="ScraperCluster_TLS_5003" >nul 2>&1
netsh advfirewall firewall delete rule name="ScraperCluster_WiFi_49152" >nul 2>&1
netsh advfirewall firewall add rule name="ScraperCluster_UI_8000" dir=in action=allow protocol=TCP localport=8000 profile=any
netsh advfirewall firewall add rule name="ScraperCluster_TLS_5003" dir=in action=allow protocol=TCP localport=5003 profile=any
netsh advfirewall firewall add rule name="ScraperCluster_WiFi_49152" dir=in action=allow protocol=UDP localport=49152 profile=any
echo [Firewall] All 3 Cluster ports are now OPEN on Private and Public networks!
pause
