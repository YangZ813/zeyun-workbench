@echo off
title AXIS CNC MES - Local Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERROR] Node.js was not found. Please install Node.js 22 LTS or newer from https://nodejs.org/
  echo.
  pause
  exit /b 1
)

echo ============================================================
echo   AXIS CNC MES - Intelligent Production Management System
echo   Local URL : http://localhost:3000
echo   LAN  URL  : see the server log below
echo   Keep this window open while using the system.
echo   Press Ctrl+C to stop the server.
echo ============================================================
echo.

start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3000'"

node server.js
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited unexpectedly. See the log above.
  echo If port 3000 is already in use, close the program using it and try again.
  echo.
  pause
)