@echo off
setlocal
title FrameForge Worker Updater

echo.
echo  FRAMEFORGE - ONE-CLICK LOCAL WORKER UPDATE
echo  ------------------------------------------
echo  This updater preserves your jobs, MP4 files, cache, worker token,
echo  Piper voice model and installed GPU applications.
echo.
echo  It will refuse to stop the worker while a production job is active.
echo  A PowerShell window will show the update and verification steps.
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $installer = Join-Path $env:TEMP 'FrameForge-Worker-Installer.ps1'; try { Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/hariaahil/supine/feature/3d-video-creator-studio/worker/install-worker.ps1' -OutFile $installer -TimeoutSec 60; if (-not (Test-Path -LiteralPath $installer -PathType Leaf) -or (Get-Item -LiteralPath $installer).Length -lt 1000) { throw 'The installer download is incomplete.' }; & $installer; if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } catch { Write-Host ('FrameForge update failed: ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }"
if errorlevel 1 (
  echo.
  echo  UPDATE FAILED. Read the error above. Your previous worker/data were
  echo  preserved if the installer could not safely complete.
  echo.
  pause
  exit /b 1
)

echo.
echo  UPDATE COMPLETED. Return to FrameForge and click Reconnect saved PC
echo  if the dashboard has not reconnected automatically.
echo.
pause
endlocal
