@echo off
title Scraper Cyber Command - 1-Click Cluster Installer
echo.
echo =========================================================================
echo   SCRAPER // 1-CLICK MULTI-PC & ANDROID WIFI CLUSTER INSTALLER
echo =========================================================================
echo.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Requesting Administrator permissions for Firewall + Auto-Boot setup...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_windows.ps1" -PullModels -RegisterBootTask -LaunchApp
pause
