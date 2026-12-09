@echo off
title Install J.A.R.V.I.S. Scraper Cyber Command Windows App
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install_Windows_App.ps1" -RegisterBootTask -LaunchApp
pause
