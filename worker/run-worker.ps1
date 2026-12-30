$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if ($env:FRAMEFORGE_DATA_DIR) {
  $dataRoot = [System.IO.Path]::GetFullPath($env:FRAMEFORGE_DATA_DIR)
} else {
  $dataRoot = Join-Path $HOME '.frameforge'
}
New-Item -ItemType Directory -Force -Path $dataRoot | Out-Null
$env:FRAMEFORGE_DATA_DIR = $dataRoot

if (-not (Test-Path '.venv')) {
  py -3 -m venv .venv
}
& .\.venv\Scripts\python.exe -m pip install --disable-pip-version-check -r requirements.txt

$env:PYTHONPATH = $PSScriptRoot
$env:PATH = "$PSScriptRoot\.venv\Scripts;$env:PATH"
$defaultAllowedOrigins = @(
  'https://frameforge-studio-liard.vercel.app',
  'https://frameforge-studio-6925ybude-hariaahil-2008s-projects.vercel.app',
  'https://frameforge-studio.thari6262.workers.dev',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
)
$allAllowedOrigins = @()
if ($env:FRAMEFORGE_ALLOWED_ORIGINS) {
  $allAllowedOrigins += $env:FRAMEFORGE_ALLOWED_ORIGINS -split ','
}
$allAllowedOrigins += $defaultAllowedOrigins
$env:FRAMEFORGE_ALLOWED_ORIGINS = (
  $allAllowedOrigins |
    ForEach-Object { $_.Trim().TrimEnd('/') } |
    Where-Object { $_ } |
    Select-Object -Unique
) -join ','
if (-not $env:FRAMEFORGE_OLLAMA_MODEL) {
  $env:FRAMEFORGE_OLLAMA_MODEL = 'qwen2.5:7b'
}

Write-Host ''
Write-Host 'FrameForge local production preflight'
Write-Host '-------------------------------------'
$requiredTools = @('ollama', 'blender', 'ffmpeg', 'ffprobe', 'piper')
foreach ($tool in $requiredTools) {
  $command = Get-Command $tool -ErrorAction SilentlyContinue
  $overrideName = "FRAMEFORGE_$($tool.ToUpper())_PATH"
  $overridePath = [Environment]::GetEnvironmentVariable($overrideName, "Process")
  if ($command) {
    Write-Host "[OK] $tool ($($command.Source))"
  } elseif ($overridePath -and (Test-Path -LiteralPath $overridePath -PathType Leaf)) {
    Write-Host "[OK] $tool ($overridePath)"
  } else {
    Write-Warning "$tool was not found. Add it to PATH or set $overrideName to its executable path."
  }
}

if (Get-Command 'ollama' -ErrorAction SilentlyContinue) {
  try {
    $modelList = & ollama list 2>$null | Out-String
    if ($modelList -notmatch [regex]::Escape($env:FRAMEFORGE_OLLAMA_MODEL)) {
      Write-Warning "Local model is not installed. Run: ollama pull $env:FRAMEFORGE_OLLAMA_MODEL"
    }
  } catch {
    Write-Warning 'Ollama is installed but its local service is not responding. Start Ollama before automatic production.'
  }
}

$tokenPath = Join-Path $dataRoot 'worker.token'
Write-Host ''
Write-Host 'FrameForge worker will listen only on http://127.0.0.1:8765'
Write-Host "After startup, paste the bearer token from: $tokenPath"
Write-Host 'Keep this terminal open while FrameForge is rendering.'
Write-Host ''

& .\.venv\Scripts\python.exe -m uvicorn frameforge.server:app --host 127.0.0.1 --port 8765
