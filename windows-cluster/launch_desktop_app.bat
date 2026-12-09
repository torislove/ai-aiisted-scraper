@echo off
cd /d "%~dp0"
start "" /min cmd /c "%~dp0start_node.bat"
timeout /t 2 /nobreak >nul
powershell -NoProfile -Command ^
  "$edge = @((Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'), (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'), (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe')) | Where-Object { Test-Path $_ } | Select-Object -First 1; if ($edge) { Start-Process $edge -ArgumentList '--app=http://localhost:8000 --window-size=1440,900' } else { Start-Process 'http://localhost:8000' }"
