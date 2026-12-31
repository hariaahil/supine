[CmdletBinding()]
param(
    [string]$DashboardOrigin = "https://frameforge-studio.thari6262.workers.dev",
    [string]$TunnelUrl = "https://frameforge-worker.targetbud.com",
    [string]$TunnelTokenFile = (Join-Path $HOME ".cloudflared\ai-token.txt")
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$WorkerRoot = $PSScriptRoot
$StartWorkerScript = Join-Path $WorkerRoot "run-worker.ps1"
$ServerFile = Join-Path $WorkerRoot "frameforge\server.py"
$DataRoot = if ($env:FRAMEFORGE_DATA_DIR) {
    [System.IO.Path]::GetFullPath($env:FRAMEFORGE_DATA_DIR)
} else {
    Join-Path $HOME ".frameforge"
}
$TokenFile = Join-Path $DataRoot "worker.token"
$LocalBase = "http://127.0.0.1:8765"
$MinimumWorkerVersion = [version]"0.4.5"

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-Health([string]$Url) {
    try {
        return Invoke-RestMethod -Uri "$Url/health" -Headers @{ "Cache-Control" = "no-cache" } -TimeoutSec 4
    } catch {
        return $null
    }
}

function Get-Listeners {
    return @(Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue)
}

function Get-ActiveWorkerJobs {
    if (-not (Test-Path -LiteralPath $TokenFile -PathType Leaf)) {
        throw "The worker token file is missing: $TokenFile. Refusing to stop the current worker."
    }
    $token = (Get-Content -LiteralPath $TokenFile -Raw).Trim()
    if (-not $token) {
        throw "The worker token file is empty. Refusing to stop the current worker."
    }
    $headers = @{ Authorization = "Bearer $token" }
    $response = Invoke-RestMethod -Uri "$LocalBase/jobs" -Headers $headers -TimeoutSec 8
    return @($response.jobs | Where-Object { $_.status -in @("queued", "running") })
}

function Stop-OutdatedFrameForgeWorker {
    $listeners = Get-Listeners
    if ($listeners.Count -eq 0) {
        return
    }

    $health = Get-Health $LocalBase
    if (-not $health -or $health.service -ne "frameforge-local-worker") {
        throw "Port 8765 is occupied by a service that did not identify as FrameForge. Nothing was stopped."
    }

    $runningVersion = [version]$health.version
    if ($runningVersion -ge $MinimumWorkerVersion) {
        Write-Host "Local worker $runningVersion is already current; no worker replacement needed." -ForegroundColor Green
        return
    }

    Write-Host "Replacing outdated local worker $runningVersion with source $SourceVersion..." -ForegroundColor Yellow
    $activeJobs = Get-ActiveWorkerJobs
    if ($activeJobs.Count -gt 0) {
        $ids = ($activeJobs | ForEach-Object { $_.id }) -join ", "
        throw "Worker $runningVersion has active jobs ($ids). Let them finish, then rerun. Nothing was stopped."
    }

    foreach ($listener in $listeners) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)" -ErrorAction SilentlyContinue
        if (
            -not $process -or
            $process.Name -notmatch "^python(w|3(\.\d+)?)?\.exe$" -or
            $process.CommandLine -notmatch "uvicorn.*frameforge\.server:app"
        ) {
            throw "Port 8765 is not owned by a positively identified FrameForge Python/Uvicorn process. Nothing was stopped."
        }
        Write-Host "Stopping old FrameForge worker PID $($listener.OwningProcess)..."
        Stop-Process -Id $listener.OwningProcess -ErrorAction Stop
    }

    $deadline = (Get-Date).AddSeconds(20)
    do {
        Start-Sleep -Milliseconds 500
        $listeners = Get-Listeners
    } while ($listeners.Count -gt 0 -and (Get-Date) -lt $deadline)

    if ($listeners.Count -gt 0) {
        throw "The old FrameForge worker did not release port 8765. Close its worker window and rerun."
    }
}

function Start-FrameForgeWorker {
    $powerShellPath = (Get-Process -Id $PID).Path
    if (-not $powerShellPath) { $powerShellPath = Join-Path $PSHOME "powershell.exe" }

    $env:FRAMEFORGE_DATA_DIR = $DataRoot
    $env:FRAMEFORGE_ALLOWED_ORIGINS = $DashboardOrigin

    $argumentLine = '-NoExit -NoProfile -ExecutionPolicy Bypass -File "' + $StartWorkerScript + '"'
    Start-Process -FilePath $powerShellPath -ArgumentList $argumentLine -WorkingDirectory $WorkerRoot | Out-Null

    $deadline = (Get-Date).AddSeconds(75)
    do {
        Start-Sleep -Seconds 2
        $health = Get-Health $LocalBase
    } while (
        (-not $health -or $health.service -ne "frameforge-local-worker" -or [version]$health.version -lt $MinimumWorkerVersion) -and
        (Get-Date) -lt $deadline
    )

    if (-not $health -or $health.service -ne "frameforge-local-worker") {
        throw "The new local worker did not become healthy. Check its PowerShell window."
    }
    if ([version]$health.version -lt $MinimumWorkerVersion) {
        throw "The process on port 8765 still reports $($health.version), not $MinimumWorkerVersion or newer."
    }
    return $health
}

function Test-DashboardCors([string]$Url, [string]$ExpectedOrigin) {
    $response = Invoke-WebRequest -Uri "$Url/health" -Headers @{ Origin = $ExpectedOrigin } -UseBasicParsing -TimeoutSec 10
    $allowOrigin = [string]$response.Headers["Access-Control-Allow-Origin"]
    if ($allowOrigin -ne $ExpectedOrigin) {
        throw "CORS at $Url does not allow '$ExpectedOrigin'. Received: '$allowOrigin'."
    }
    return $allowOrigin
}

Write-Host "FrameForge Studio worker replacement and tunnel startup" -ForegroundColor Green
Write-Host "Worker source: $WorkerRoot"
Write-Host "Data directory: $DataRoot"
Write-Host "Dashboard origin: $DashboardOrigin"
Write-Host "Tunnel URL: $TunnelUrl"

Write-Step "Validate worker source"
if (-not (Test-Path -LiteralPath $StartWorkerScript -PathType Leaf)) {
    throw "Missing run-worker.ps1 in $WorkerRoot"
}
if (-not (Test-Path -LiteralPath $ServerFile -PathType Leaf)) {
    throw "Missing frameforge\server.py in $WorkerRoot"
}
$serverSource = Get-Content -LiteralPath $ServerFile -Raw
$versionMatch = [regex]::Match($serverSource, 'WORKER_VERSION\s*=\s*"(?<version>\d+\.\d+\.\d+)"')
if (-not $versionMatch.Success) {
    throw "Could not read WORKER_VERSION from frameforge\server.py."
}
$SourceVersion = [version]$versionMatch.Groups["version"].Value
if ($SourceVersion -lt $MinimumWorkerVersion) {
    throw "This source is worker $SourceVersion. Live production activity requires $MinimumWorkerVersion or newer."
}
Write-Host "Source worker version: $SourceVersion" -ForegroundColor Green

Write-Step "Replace an outdated local worker if one is running"
Stop-OutdatedFrameForgeWorker

Write-Step "Start or reuse the verified worker $SourceVersion"
$localHealth = Get-Health $LocalBase
if (-not $localHealth) {
    $listeners = Get-Listeners
    if ($listeners.Count -gt 0) {
        throw "Port 8765 became occupied by an unidentified service. Nothing else was stopped."
    }
    $localHealth = Start-FrameForgeWorker
} elseif ([version]$localHealth.version -lt $MinimumWorkerVersion) {
    throw "An outdated worker is still responding on port 8765."
}
Write-Host "Local worker: $($localHealth.version)" -ForegroundColor Green

Write-Step "Verify local CORS for the production dashboard"
$localAllowOrigin = Test-DashboardCors -Url $LocalBase -ExpectedOrigin $DashboardOrigin
Write-Host "Local CORS allows $localAllowOrigin" -ForegroundColor Green

Write-Step "Locate Cloudflare Tunnel"
if (-not (Test-Path -LiteralPath $TunnelTokenFile -PathType Leaf)) {
    throw "Tunnel token file not found at $TunnelTokenFile. The local worker is ready, but the tunnel was not changed."
}
$cloudflaredCommand = Get-Command cloudflared -ErrorAction SilentlyContinue
if ($env:FRAMEFORGE_CLOUDFLARED_PATH -and (Test-Path -LiteralPath $env:FRAMEFORGE_CLOUDFLARED_PATH -PathType Leaf)) {
    $CloudflaredPath = $env:FRAMEFORGE_CLOUDFLARED_PATH
} elseif ($cloudflaredCommand) {
    $CloudflaredPath = $cloudflaredCommand.Source
} else {
    throw "cloudflared.exe was not found in PATH. The local worker is healthy, but the tunnel was not changed."
}

Write-Step "Replace the existing connector for this tunnel"
$tokenNeedle = [System.IO.Path]::GetFullPath($TunnelTokenFile)
$runningTunnelProcesses = @(
    Get-CimInstance Win32_Process -Filter "Name = 'cloudflared.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match "tunnel\s+run" }
)
$matchingConnectors = @(
    $runningTunnelProcesses | Where-Object {
        $_.CommandLine.IndexOf($tokenNeedle, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    }
)
foreach ($connector in $matchingConnectors) {
    Write-Host "Stopping old FrameForge tunnel connector PID $($connector.ProcessId)..."
    Stop-Process -Id $connector.ProcessId -ErrorAction Stop
}
Start-Sleep -Seconds 2

$tunnelArguments = 'tunnel run --token-file "' + $TunnelTokenFile + '"'
Start-Process -FilePath $CloudflaredPath -ArgumentList $tunnelArguments -WorkingDirectory $HOME | Out-Null
Write-Host "Started Cloudflare Tunnel connector. Keep its window open." -ForegroundColor Green

Write-Step "Verify the public tunnel now reaches worker $SourceVersion"
$remoteHealth = $null
$deadline = (Get-Date).AddSeconds(90)
do {
    Start-Sleep -Seconds 3
    $remoteHealth = Get-Health $TunnelUrl
} while (
    (-not $remoteHealth -or $remoteHealth.service -ne "frameforge-local-worker" -or [version]$remoteHealth.version -lt $MinimumWorkerVersion) -and
    (Get-Date) -lt $deadline
)

if (-not $remoteHealth -or $remoteHealth.service -ne "frameforge-local-worker") {
    throw "The public tunnel did not return a healthy FrameForge worker within 90 seconds. Local worker remains available."
}
if ([version]$remoteHealth.version -lt $MinimumWorkerVersion) {
    $unmatched = @($runningTunnelProcesses | Where-Object {
        $_.CommandLine.IndexOf($tokenNeedle, [System.StringComparison]::OrdinalIgnoreCase) -lt 0
    })
    if ($unmatched.Count -gt 0) {
        throw "The tunnel still returns worker $($remoteHealth.version). Found other cloudflared tunnel-run processes that do not identify the configured token file. Check for another connector for the same tunnel on this PC or another host; the script did not stop unrelated connectors."
    }
    throw "The tunnel still returns worker $($remoteHealth.version), while local worker is $($localHealth.version). The tunnel's ingress may point to another machine or service."
}
if ([version]$remoteHealth.version -ne [version]$localHealth.version) {
    throw "Local worker $($localHealth.version) and public tunnel worker $($remoteHealth.version) do not match."
}

$remoteAllowOrigin = Test-DashboardCors -Url $TunnelUrl -ExpectedOrigin $DashboardOrigin

Write-Step "Verify Director Mode API and GPU tools"
$token = (Get-Content -LiteralPath $TokenFile -Raw).Trim()
$headers = @{ Authorization = "Bearer $token" }
$storyResponse = Invoke-RestMethod -Uri "$TunnelUrl/story-bibles" -Headers $headers -TimeoutSec 10
if ($null -eq $storyResponse.story_bibles) {
    throw "The tunnel worker responded, but the Story Bible API is unavailable."
}
$localLibrary = Invoke-RestMethod -Uri "$LocalBase/library" -Headers $headers -TimeoutSec 10
$remoteLibrary = Invoke-RestMethod -Uri "$TunnelUrl/library" -Headers $headers -TimeoutSec 10
if (-not $localLibrary.root -or -not $remoteLibrary.root) {
    throw "The local asset library API could not be verified through both local and tunnel endpoints."
}
$toolResponse = Invoke-RestMethod -Uri "$TunnelUrl/tools" -Headers $headers -TimeoutSec 10

Write-Host ""
Write-Host "FrameForge Studio is ready." -ForegroundColor Green
Write-Host "Local worker version:  $($localHealth.version)"
Write-Host "Tunnel worker version: $($remoteHealth.version)"
Write-Host "Dashboard CORS:        $remoteAllowOrigin"
Write-Host "Saved story bibles:    $($storyResponse.story_bibles.Count)"
Write-Host "Local asset library:   $($remoteLibrary.root)"
foreach ($name in @("ollama", "blender", "piper", "ffmpeg", "ffprobe")) {
    $entry = $toolResponse.tools.$name
    $state = if ($entry.available) { "OK" } else { "NOT AVAILABLE" }
    Write-Host ("{0}: {1} ({2})" -f $name, $state, $entry.version)
}
Write-Host "Worker and Cloudflare Tunnel windows must remain open."
