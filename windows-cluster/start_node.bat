@echo off
title J.A.R.V.I.S. Cluster Node Server
cd /d "%~dp0"
set PYTHONUTF8=1
where python >nul 2>&1
if %errorlevel%==0 (
  python -m uvicorn node:app --host 0.0.0.0 --port 8000
  goto :end
)
where py >nul 2>&1
if %errorlevel%==0 (
  py -3 -m uvicorn node:app --host 0.0.0.0 --port 8000
  goto :end
)
echo [ERROR] Python 3 not found. Run Install_Windows_App.bat first.
:end
if errorlevel 1 pause
