@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync-gh-pages.ps1"
if errorlevel 1 echo Sync failed.
pause
