@echo off
rem DOCX guncelle: kodu (bu klasor, KaliteX dahil) ve veriyi (yandaki docx-veri) GitHub'dan tek seferde ceker.
rem docx-veri yoksa indirir. Yerel isler korunur: gonderilmemis commit'ler yeni gelenlerin ustune alinir, kaydedilmemis
rem degisiklikler bekletilip geri konur, git'e eklenmemis dosyalara dokunulmaz. Cakisma olursa o klasor durur ve ne
rem yapilacagi yazilir; hicbir sey silinmez. Pencere sonda bekler; beklemeden calistirmak icin: guncelle.cmd /bekleme
rem Not: parantezli bloklarin icinde degisken yazdirilmaz (klasor adindaki parantez blogu bozar).
chcp 65001 >nul
title DOCX guncelle
setlocal EnableExtensions
set "KOD=%~dp0"
set "KOD=%KOD:~0,-1%"
for %%i in ("%KOD%\..") do set "UST=%%~fi"
set "SORUN="
where git >nul 2>nul
if not errorlevel 1 goto git_var
set "SORUN=1"
echo Git bulunamadi: https://git-scm.com/download/win adresinden kurup tekrar deneyin.
goto son
:git_var

call :cek "%KOD%" "docx: kod ve KaliteX"
if exist "%UST%\docx-veri\.git" (call :cek "%UST%\docx-veri" "docx-veri: veri") else (call :indir)
if exist "%UST%\kalitex-arsiv\.git" call :cek "%UST%\kalitex-arsiv" "kalitex-arsiv: KaliteX arsivi"

where node >nul 2>nul
if errorlevel 1 echo Not: Node.js yok; test modu ve araclar icin gerekir: https://nodejs.org
echo.
if defined SORUN (echo Bazi klasorler guncellenemedi; yukaridaki mesajlara bakin.) else (echo Hepsi guncel.)

:son
if /i not "%~1"=="/bekleme" pause
if defined SORUN exit /b 1
exit /b 0

:cek
echo.
echo === %~2
git -C "%~1" pull --rebase --autostash
if errorlevel 1 goto cek_hata
rem bekletilen degisiklik geri konurken cakistiysa git hata vermez: cakisan dosya var mi?
for /f "delims=" %%f in ('git -C "%~1" diff --name-only --diff-filter=U 2^>nul') do goto cek_cakisma
goto :eof
:cek_hata
set "SORUN=1"
echo %~2: guncellenemedi. O klasorde "git status" ile bakin; yarim kalan islemden vazgecmek icin "git rebase --abort".
goto :eof
:cek_cakisma
set "SORUN=1"
echo %~2: guncellendi ama kaydedilmemis degisikliklerin yeni gelenlerle ayni yerde.
echo   Cakisan dosyalarda cakisma isaretleri var; degisikliklerin asli "git stash list" icinde duruyor, kaybolmadi.
echo   Cakismayi cozup "git stash drop" yapin ya da yardim isteyin. Cakisan dosyalar:
git -C "%~1" diff --name-only --diff-filter=U
goto :eof

:indir
rem docx-veri'nin adresi docx'inkinden: .../docx.git yerine .../docx-veri.git
set "ADRES="
for /f "delims=" %%u in ('git -C "%KOD%" remote get-url origin 2^>nul') do set "ADRES=%%u"
set "VERI=https://github.com/TheVanerr/docx-veri.git"
if defined ADRES if /i "%ADRES:~-9%"=="/docx.git" set "VERI=%ADRES:~0,-9%/docx-veri.git"
echo.
echo === docx-veri yok, indiriliyor: %UST%\docx-veri
git clone "%VERI%" "%UST%\docx-veri"
if not errorlevel 1 goto :eof
set "SORUN=1"
echo docx-veri indirilemedi. Gizli depodur: GitHub hesabiyla giris istenirse girin, sonra tekrar deneyin.
goto :eof
