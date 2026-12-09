@echo off
title J.A.R.V.I.S. Scraper Cyber Command
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start_Desktop_App.ps1"
if errorlevel 1 pause
