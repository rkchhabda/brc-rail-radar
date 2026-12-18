@echo off
title BRC Rail Radar
echo Starting BRC Rail Radar (local, provisional WTT simulation)...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0START_APP.ps1" %*
if errorlevel 1 (
  echo.
  echo Start failed. See the message above.
  pause
  exit /b 1
)
ping -n 3 127.0.0.1 >nul
exit /b 0
