@echo off
rem DOCX test modu: program bu bilgisayardaki koddan canli, veri docx-veri'den yalniz okunur (yazma kapali).
rem Tarayicida http://docx-test.localhost:5757/ acilir. Kapatmak icin bu pencereyi kapatin.
rem Ayrinti: README.md > Test modu
chcp 65001 >nul
title DOCX test modu
cd /d "%~dp0"
node araclar\test-sunucu.mjs %*
if errorlevel 1 pause
