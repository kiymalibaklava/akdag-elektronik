# Akdağ Elektronik — Gece 23:00 Otomatik Wolvox Senkron Görevi Kurulumu
# Her gece 23:00'te (PC kapalıysa açılır açılmaz) salt-okunur olarak:
#   1) Cari & Fatura (22 + AKDAGR) -> web sitesi
#   2) Stok Farkları & Yeni Ürünler -> Admin Wolvox Onay Kuyruğu (wolvox_taslak)
#
# Çalıştırmak için PowerShell'de:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-nightly-wolvox-task.ps1

$ErrorActionPreference = "Stop"
$TaskName = "AkdagGeceWolvoxSenkron"
$ProjectDir = Split-Path -Parent $PSScriptRoot
$NodePath = (Get-Command node -ErrorAction Stop).Source
$ScriptPath = Join-Path $PSScriptRoot "nightly-wolvox-sync.js"
$EnvPath = Join-Path $ProjectDir ".env.local"

if (-not (Test-Path -LiteralPath $ScriptPath)) {
  throw "Senkron scripti bulunamadi: $ScriptPath"
}
if (-not (Test-Path -LiteralPath $EnvPath)) {
  Write-Host "UYARI: .env.local dosyasi bulunamadi ($EnvPath)." -ForegroundColor Yellow
  Write-Host "Gorev olusturulacak, ancak calismadan once .env.local dosyasini proje kokune ekleyin." -ForegroundColor Yellow
}

$Action = New-ScheduledTaskAction `
  -Execute $NodePath `
  -Argument "`"$ScriptPath`"" `
  -WorkingDirectory $ProjectDir

$Trigger = New-ScheduledTaskTrigger `
  -Daily `
  -At 23:00

$Settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -Hidden `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
  -RestartCount 2 `
  -RestartInterval (New-TimeSpan -Minutes 10)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Akdag Elektronik - Her gece 23:00 (PC kapaliysa acilista) salt-okunur Wolvox -> Web Cari/Fatura ve Onayli Stok Kuyrugu senkronu" `
  -Force | Out-Null

$Info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host " OK: '$TaskName' gorevi basariyla kuruldu!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host " Zamanlama       : Her gun 23:00 (PC kapaliysa acilir acilmaz calisir)"
Write-Host " Sonraki Calisma : $($Info.NextRunTime)"
Write-Host " Tekrar Deneme   : Hata durumunda 10 dk arayla 2 kez"
Write-Host " Log Dosyasi     : $(Join-Path $ProjectDir 'logs\nightly-wolvox-sync.log')"
Write-Host ""
Write-Host " Hemen test etmek icin : Start-ScheduledTask -TaskName '$TaskName'" -ForegroundColor Cyan
Write-Host " Kuru test (yazmadan)  : npm run wolvox:nightly -- --dry-run" -ForegroundColor Cyan
Write-Host " Kaldirmak icin        : Unregister-ScheduledTask -TaskName '$TaskName' -Confirm:`$false" -ForegroundColor Yellow
Write-Host ""
