$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv')) { py -3 -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:PYTHONPATH = $PSScriptRoot
Write-Host 'FrameForge worker is local-only at http://127.0.0.1:8765'
Write-Host "Worker token: $((Get-Content (Join-Path $HOME '.frameforge\worker.token') -Raw).Trim())"
& .\.venv\Scripts\python.exe -m uvicorn frameforge.server:app --host 127.0.0.1 --port 8765
