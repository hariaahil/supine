$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv')) { py -3 -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:PYTHONPATH = $PSScriptRoot
if (-not $env:FRAMEFORGE_ALLOWED_ORIGINS) {
  $env:FRAMEFORGE_ALLOWED_ORIGINS = 'https://frameforge-studio-liard.vercel.app,http://localhost:3000,http://127.0.0.1:3000'
}
Write-Host 'FrameForge worker is local-only at http://127.0.0.1:8765'
Write-Host 'After startup, copy the bearer token from %USERPROFILE%\\.frameforge\\worker.token.'
& .\.venv\Scripts\python.exe -m uvicorn frameforge.server:app --host 127.0.0.1 --port 8765
