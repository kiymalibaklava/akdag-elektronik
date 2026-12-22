@echo off
chcp 65001 >nul
title Akdağ Elektronik — Gece 23:00 Wolvox Otomasyon Kurulumu

echo ============================================================
echo   Akdağ Elektronik — Gece 23:00 Wolvox Otomasyonu Kurulumu
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [HATA] Bu bilgisayarda Node.js kurulu degil!
  echo Lutfen https://nodejs.org adresinden LTS surumunu kurup tekrar deneyin.
  echo.
  pause
  exit /b 1
)

if not exist "%~dp0..\.env.local" (
  echo [UYARI] Proje kokunde .env.local dosyasi bulunamadi!
  echo Anahtarlar olmadan senkronizasyon calisamaz.
  echo.
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-nightly-wolvox-task.ps1"
if errorlevel 1 (
  echo.
  echo [HATA] Gorev kurulumu basarisiz oldu.
  echo Bu dosyaya sag tiklayip "Yonetici olarak calistir" secenegini deneyin.
  echo.
  pause
  exit /b 1
)

echo.
pause
