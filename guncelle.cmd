@echo off
rem DOCX guncelle: kodu (bu klasor: DOCX, KaliteX, PPX; GitHub'da TheVanerr.github.io) ve veriyi (yandaki docx-veri,
rem KaliteX arsivi dahil) GitHub'dan tek seferde ceker. docx-veri yoksa indirir. Yerel isler korunur: gonderilmemis
rem commit'ler yeni gelenlerin ustune alinir, kaydedilmemis degisiklikler bekletilip geri konur, git'e eklenmemis
rem dosyalara dokunulmaz. Cakisma olursa o klasor durur ve ne yapilacagi yazilir; hicbir sey silinmez. docx-veri'deki
rem STEP ve buyuk CAD dosyalari Git LFS'le iner (git-lfs Git for Windows'la gelir; yoksa durur). Pencere sonda
rem bekler; beklemeden calistirmak icin: guncelle.cmd /bekleme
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
git lfs version >nul 2>nul
if not errorlevel 1 goto lfs_var
set "SORUN=1"
echo Git LFS bulunamadi; docx-veri'deki STEP ve buyuk CAD dosyalari onunla iner.
echo Git'i https://git-scm.com/download/win adresinden yeniden kurun (kurulumda Git LFS secili kalsin), sonra tekrar deneyin.
goto son
:lfs_var

rem Kod deposunun adi 08.12.2026'da docx'ten TheVanerr.github.io'ya degisti: eski adres GitHub'da yonlendirilir, yenisi yazilir
set "ADRES="
for /f "delims=" %%u in ('git -C "%KOD%" remote get-url origin 2^>nul') do set "ADRES=%%u"
set "YENI="
if defined ADRES if /i "%ADRES:~-9%"=="/docx.git" set "YENI=%ADRES:~0,-9%/TheVanerr.github.io.git"
if defined ADRES if /i "%ADRES:~-5%"=="/docx" set "YENI=%ADRES:~0,-5%/TheVanerr.github.io.git"
if defined YENI git -C "%KOD%" remote set-url origin "%YENI%"
if defined YENI echo Kod deposunun adresi yenilendi: TheVanerr.github.io

call :cek "%KOD%" "docx: kod (DOCX, KaliteX, PPX)"
if exist "%UST%\docx-veri\.git" (call :cek "%UST%\docx-veri" "docx-veri: veri" lfs) else (call :indir)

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
if /i "%~3"=="lfs" call :lfs "%~1" "%~2"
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
rem docx-veri'nin adresi kod deposununkinden: .../TheVanerr.github.io.git yerine .../docx-veri.git
set "ADRES="
for /f "delims=" %%u in ('git -C "%KOD%" remote get-url origin 2^>nul') do set "ADRES=%%u"
set "VERI=https://github.com/TheVanerr/docx-veri.git"
if defined ADRES if /i "%ADRES:~-24%"=="/TheVanerr.github.io.git" set "VERI=%ADRES:~0,-24%/docx-veri.git"
echo.
echo === docx-veri yok, indiriliyor: %UST%\docx-veri
git clone "%VERI%" "%UST%\docx-veri"
if errorlevel 1 goto indir_hata
call :lfs "%UST%\docx-veri" "docx-veri: veri"
goto :eof
:indir_hata
set "SORUN=1"
echo docx-veri indirilemedi. Gizli depodur: GitHub hesabiyla giris istenirse girin, sonra tekrar deneyin.
goto :eof

:lfs
rem Git LFS: gonderirken buyuk dosyalari da yukleyen kanca kurulur (yalniz bu depoda). git pull bu dosyalari zaten
rem indirir; git lfs pull eksik kalani tamamlar (ornegin git-lfs'siz cekilmis eski kopyada kalan isaretci dosyalar).
git -C "%~1" lfs install --local >nul
if errorlevel 1 goto lfs_hata
git -C "%~1" lfs pull
if errorlevel 1 goto lfs_hata
goto :eof
:lfs_hata
set "SORUN=1"
echo %~2: Git LFS dosyalari (STEP ve buyuk CAD) indirilemedi; yukaridaki mesaja bakin. Internet baglantisini ve GitHub girisini kontrol edip tekrar deneyin.
goto :eof
