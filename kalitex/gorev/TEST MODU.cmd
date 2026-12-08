@echo off
title KaliteX Gorev TEST MODU
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js bulunamadi. https://nodejs.org adresinden LTS surumunu kurup tekrar deneyin.
  pause
  exit /b 1
)
node "%~dp0_test\sunucu.mjs"
echo.
echo Test sunucusu kapandi.
pause
