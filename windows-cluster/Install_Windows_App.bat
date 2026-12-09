@echo off
title Install J.A.R.V.I.S. Scraper Cyber Command Windows App
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator permissions for automatic Firewall, Boot Task, and App setup...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install_Windows_App.ps1" -RegisterBootTask -LaunchApp
pause
