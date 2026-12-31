@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0compact.ps1" %*
pause
