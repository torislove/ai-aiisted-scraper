@echo off
cd /d "%~dp0"
set PYTHONUTF8=1
python -m uvicorn node:app --host 0.0.0.0 --port 8000
