# Akdağ Cari — Otomatik Arka Plan Senkronizasyon Görevi Kurulumu
# Her 10 dakikada bir salt-okunur olarak aktif yılı (2026) web sitesiyle eşitler.
# Çalıştırmak için PowerShell'de:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-cari-sync-task.ps1

$ErrorActionPreference = "Stop"
$TaskName = "AkdagCariCanliSenkron"
$ProjectDir = Split-Path -Parent $PSScriptRoot
$NodePath = (Get-Command node -ErrorAction Stop).Source
$ScriptPath = Join-Path $PSScriptRoot "sync-cari.js"

$Action = New-ScheduledTaskAction `
  -Execute $NodePath `
  -Argument "`"$ScriptPath`" --active-only" `
  -WorkingDirectory $ProjectDir

$Trigger = New-ScheduledTaskTrigger `
  -Once `
  -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 10) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$Settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -DontStopIfGoingOnBatteries `
  -AllowStartIfOnBatteries `
  -Hidden `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 5)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Akdag Elektronik Cari Programi - her 10 dakikada bir salt-okunur otomatik senkronizasyon" `
  -Force | Out-Null

Write-Host "OK: '$TaskName' gorevi basariyla olusturuldu (her 10 dakikada bir calisir)." -ForegroundColor Green
Write-Host "Test etmek icin: Start-ScheduledTask -TaskName '$TaskName'" -ForegroundColor Cyan
Write-Host "Kaldirmak icin : Unregister-ScheduledTask -TaskName '$TaskName' -Confirm:`$false" -ForegroundColor Yellow
