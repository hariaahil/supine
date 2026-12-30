[CmdletBinding()]
param(
    [string]$DashboardOrigin = "https://frameforge-studio.thari6262.workers.dev",
    [string]$TunnelUrl = "https://frameforge-worker.targetbud.com",
    [string]$PiperModelPath = $env:FRAMEFORGE_PIPER_MODEL
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repository = "hariaahil/supine"
$SourceCommit = "f6dad62d19dbdc515da5c51f1d67382d5a965c0a"
$RawBase = "https://raw.githubusercontent.com/$Repository/$SourceCommit"
$WorkerRoot = $PSScriptRoot
$RepoRoot = Split-Path -Parent $WorkerRoot
$ServerFile = Join-Path $WorkerRoot "frameforge\server.py"
$RunScript = Join-Path $WorkerRoot "run-worker.ps1"
$DataRoot = if ($env:FRAMEFORGE_DATA_DIR) {
    [System.IO.Path]::GetFullPath($env:FRAMEFORGE_DATA_DIR)
} else {
    Join-Path $HOME ".frameforge"
}
$TokenFile = Join-Path $DataRoot "worker.token"
$LocalBase = "http://127.0.0.1:8765"
$MinimumVersion = [version]"0.4.2"
$VenvPython = Join-Path $WorkerRoot ".venv\Scripts\python.exe"
$StageRoot = Join-Path $env:TEMP ("FrameForgeProgressUpdate-" + [guid]::NewGuid().ToString("N"))
$StageFrameForge = Join-Path $StageRoot "frameforge"
$BackupRoot = Join-Path $DataRoot "backups"
$BackupDir = Join-Path $BackupRoot ("progress-worker-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
$Files = @(
    "server.py",
    "local_planner.py",
    "pipeline.py",
    "storyboard_renderer.py",
    "job_store.py"
)
$WorkerWasStopped = $false
$FilesInstalled = $false

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-WorkerHealth([string]$Url) {
    try {
        return Invoke-RestMethod -Uri "$Url/health" -Headers @{ "Cache-Control" = "no-cache" } -TimeoutSec 5
    } catch {
        return $null
    }
}

function Get-WorkerListeners {
    return @(Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue)
}

function Test-DashboardCors([string]$Url) {
    $response = Invoke-WebRequest -Uri "$Url/health" -Headers @{ Origin = $DashboardOrigin; "Cache-Control" = "no-cache" } -UseBasicParsing -TimeoutSec 10
    $allowed = [string]$response.Headers["Access-Control-Allow-Origin"]
    if ($allowed -ne $DashboardOrigin) {
        throw "CORS at $Url does not allow $DashboardOrigin (received '$allowed')."
    }
    return $allowed
}

function Resolve-PiperModel {
    if ($PiperModelPath -and (Test-Path -LiteralPath $PiperModelPath -PathType Leaf)) {
        return [System.IO.Path]::GetFullPath($PiperModelPath)
    }

    $candidateRoots = @(
        (Join-Path $HOME "FrameForge\voices"),
        "C:\FrameForge\voices",
        (Join-Path $DataRoot "voices")
    ) | Where-Object { Test-Path -LiteralPath $_ -PathType Container }

    $models = @()
    foreach ($root in $candidateRoots) {
        $models += @(Get-ChildItem -LiteralPath $root -Filter "*.onnx" -File -ErrorAction SilentlyContinue)
    }
    $models = @($models | Sort-Object FullName -Unique)

    $preferred = @($models | Where-Object { $_.Name -eq "en_US-lessac-medium.onnx" })
    if ($preferred.Count -eq 1) {
        return $preferred[0].FullName
    }
    if ($models.Count -eq 1) {
        return $models[0].FullName
    }
    if ($models.Count -gt 1) {
        throw "More than one Piper voice model was found. Rerun with -PiperModelPath set to the exact .onnx model used by your existing worker. Nothing has been stopped."
    }
    throw "FRAMEFORGE_PIPER_MODEL is not set in this PowerShell session and no voice model was found in the standard FrameForge voice folders. Rerun with -PiperModelPath 'FULL_PATH_TO_YOUR_VOICE.onnx'. Nothing has been stopped."
}

try {
    Write-Host "FrameForge progress-enabled worker updater" -ForegroundColor Green
    Write-Host "Repository: $Repository"
    Write-Host "Pinned source commit: $SourceCommit"
    Write-Host "Worker folder: $WorkerRoot"
    Write-Host "Data folder: $DataRoot"

    Write-Step "Validate local worker folder and persistent settings"
    if (-not (Test-Path -LiteralPath $RunScript -PathType Leaf) -or -not (Test-Path -LiteralPath $ServerFile -PathType Leaf)) {
        throw "This script must be placed in the worker folder beside run-worker.ps1."
    }
    if (-not (Test-Path -LiteralPath $VenvPython -PathType Leaf)) {
        throw "The existing worker Python environment was not found at $VenvPython. This updater will not create a replacement environment."
    }
    if (-not (Test-Path -LiteralPath $TokenFile -PathType Leaf)) {
        throw "The existing worker token file is missing at $TokenFile. Nothing has been changed."
    }
    $token = (Get-Content -LiteralPath $TokenFile -Raw).Trim()
    if (-not $token) { throw "The worker token file is empty. Nothing has been changed." }

    $ResolvedPiperModel = Resolve-PiperModel
    if (-not (Test-Path -LiteralPath $ResolvedPiperModel -PathType Leaf)) {
        throw "The configured Piper voice model does not exist: $ResolvedPiperModel"
    }
    $env:FRAMEFORGE_PIPER_MODEL = $ResolvedPiperModel
    $env:FRAMEFORGE_DATA_DIR = $DataRoot
    $env:FRAMEFORGE_ALLOWED_ORIGINS = $DashboardOrigin

    Write-Host "Piper voice model: $ResolvedPiperModel" -ForegroundColor Green

    Write-Step "Download the five progress-enabled Python modules"
    New-Item -ItemType Directory -Path $StageFrameForge -Force | Out-Null
    foreach ($name in $Files) {
        $uri = "$RawBase/worker/frameforge/$name" + "?cachebust=$SourceCommit"
        $destination = Join-Path $StageFrameForge $name
        Invoke-WebRequest -Uri $uri -OutFile $destination -UseBasicParsing -TimeoutSec 60 -Headers @{ "User-Agent" = "FrameForge-Progress-Updater" }
        if (-not (Test-Path -LiteralPath $destination -PathType Leaf) -or (Get-Item -LiteralPath $destination).Length -lt 100) {
            throw "GitHub returned an empty or incomplete file: $name"
        }
        Write-Host "Downloaded $name"
    }

    $newServer = Get-Content -LiteralPath (Join-Path $StageFrameForge "server.py") -Raw
    $versionMatch = [regex]::Match($newServer, 'WORKER_VERSION\s*=\s*"(?<version>\d+\.\d+\.\d+)"')
    if (-not $versionMatch.Success -or [version]$versionMatch.Groups["version"].Value -lt $MinimumVersion) {
        throw "Pinned source does not contain worker $MinimumVersion or newer."
    }
    if ($newServer -notmatch '@app\.get\("/story-bibles"\)') {
        throw "Pinned source is missing the Director Mode Story Bible API."
    }
    if ($newServer -notmatch '@app\.get\("/jobs/\{job_id\}/events"\)') {
        throw "Pinned source is missing the authenticated Live Studio event API."
    }
    $env:PYTHONPATH = $WorkerRoot
    & $VenvPython -m py_compile @(
        (Join-Path $StageFrameForge "server.py"),
        (Join-Path $StageFrameForge "local_planner.py"),
        (Join-Path $StageFrameForge "pipeline.py"),
        (Join-Path $StageFrameForge "storyboard_renderer.py"),
        (Join-Path $StageFrameForge "job_store.py")
    )
    if ($LASTEXITCODE -ne 0) { throw "Python syntax compilation failed. Existing worker has not been stopped." }
    Write-Host "Source validated: worker $($versionMatch.Groups['version'].Value)" -ForegroundColor Green

    Write-Step "Check current worker and protect active productions"
    $listeners = Get-WorkerListeners
    $currentHealth = Get-WorkerHealth $LocalBase
    if ($listeners.Count -gt 0 -and (-not $currentHealth -or $currentHealth.service -ne "frameforge-local-worker")) {
        throw "Port 8765 is occupied by a service that did not identify as FrameForge. Nothing was stopped."
    }
    if ($currentHealth -and $currentHealth.service -eq "frameforge-local-worker") {
        $headers = @{ Authorization = "Bearer $token" }
        $jobResponse = Invoke-RestMethod -Uri "$LocalBase/jobs" -Headers $headers -TimeoutSec 10
        $activeJobs = @($jobResponse.jobs | Where-Object { $_.status -in @("queued", "running") })
        if ($activeJobs.Count -gt 0) {
            $ids = ($activeJobs | ForEach-Object { $_.id }) -join ", "
            throw "Active production jobs detected ($ids). Let them finish before updating. Nothing was stopped."
        }

        $listener = $listeners | Select-Object -First 1
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)" -ErrorAction SilentlyContinue
        $expectedPython = [System.IO.Path]::GetFullPath($VenvPython)
        $actualPython = if ($process.ExecutablePath) { [System.IO.Path]::GetFullPath($process.ExecutablePath) } else { "" }
        if (
            -not $process -or
            $process.Name -notmatch "^python(w|3(\.\d+)?)?\.exe$" -or
            $process.CommandLine -notmatch "uvicorn.*frameforge\.server:app" -or
            $actualPython -ine $expectedPython
        ) {
            throw "Port 8765 is not owned by the expected FrameForge virtual-environment process. Nothing was stopped."
        }

        Write-Host "Current worker version: $($currentHealth.version)"
        if ([version]$currentHealth.version -ge $MinimumVersion) {
            Write-Host "Worker already reports $($currentHealth.version); the progress-enabled update is already installed." -ForegroundColor Green
        }
        Write-Host "Stopping idle FrameForge worker PID $($process.ProcessId)..."
        Stop-Process -Id $process.ProcessId -ErrorAction Stop
        $WorkerWasStopped = $true

        $deadline = (Get-Date).AddSeconds(20)
        do {
            Start-Sleep -Milliseconds 500
            $listeners = Get-WorkerListeners
        } while ($listeners.Count -gt 0 -and (Get-Date) -lt $deadline)
        if ($listeners.Count -gt 0) {
            throw "The FrameForge worker did not release port 8765. Close its old worker window and rerun."
        }
    } elseif ($listeners.Count -gt 0) {
        throw "Port 8765 is occupied. Nothing was stopped."
    }

    Write-Step "Back up and replace only the progress-related source modules"
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $BackupDir "frameforge") -Force | Out-Null
    foreach ($name in $Files) {
        $sourcePath = Join-Path $WorkerRoot ("frameforge\" + $name)
        if (Test-Path -LiteralPath $sourcePath -PathType Leaf) {
            Copy-Item -LiteralPath $sourcePath -Destination (Join-Path $BackupDir ("frameforge\" + $name)) -Force
        }
        Copy-Item -LiteralPath (Join-Path $StageFrameForge $name) -Destination $sourcePath -Force
    }
    $FilesInstalled = $true

    Write-Step "Start the updated local worker"
    $powerShellPath = (Get-Process -Id $PID).Path
    if (-not $powerShellPath) { $powerShellPath = Join-Path $PSHOME "powershell.exe" }
    $arguments = '-NoExit -NoProfile -ExecutionPolicy Bypass -File "' + $RunScript + '"'
    Start-Process -FilePath $powerShellPath -ArgumentList $arguments -WorkingDirectory $WorkerRoot | Out-Null

    $localHealth = $null
    $deadline = (Get-Date).AddSeconds(90)
    do {
        Start-Sleep -Seconds 2
        $localHealth = Get-WorkerHealth $LocalBase
    } while (
        (-not $localHealth -or $localHealth.service -ne "frameforge-local-worker" -or [version]$localHealth.version -lt $MinimumVersion) -and
        (Get-Date) -lt $deadline
    )
    if (-not $localHealth -or $localHealth.service -ne "frameforge-local-worker" -or [version]$localHealth.version -lt $MinimumVersion) {
        throw "Updated local worker did not report $MinimumVersion or newer. Check its new PowerShell window. Backup: $BackupDir"
    }

    Write-Step "Verify local Director Mode, tools and dashboard CORS"
    $headers = @{ Authorization = "Bearer $token" }
    $stories = Invoke-RestMethod -Uri "$LocalBase/story-bibles" -Headers $headers -TimeoutSec 10
    $tools = Invoke-RestMethod -Uri "$LocalBase/tools" -Headers $headers -TimeoutSec 10
    if ($null -eq $stories.story_bibles -or $null -eq $tools.tools) {
        throw "Local worker started but a required authenticated API is missing. Backup: $BackupDir"
    }
    $openApi = Invoke-RestMethod -Uri "$LocalBase/openapi.json" -TimeoutSec 10
    if ($openApi.paths.PSObject.Properties.Name -notcontains "/jobs/{job_id}/events") {
        throw "Local worker started but its Live Studio event route is missing. Backup: $BackupDir"
    }
    $localCors = Test-DashboardCors -Url $LocalBase

    Write-Step "Verify the existing Cloudflare Tunnel reaches this same worker"
    $remoteHealth = $null
    $deadline = (Get-Date).AddSeconds(60)
    do {
        Start-Sleep -Seconds 3
        $remoteHealth = Get-WorkerHealth $TunnelUrl
    } while (
        (-not $remoteHealth -or $remoteHealth.service -ne "frameforge-local-worker" -or [version]$remoteHealth.version -lt $MinimumVersion) -and
        (Get-Date) -lt $deadline
    )
    if (-not $remoteHealth -or $remoteHealth.service -ne "frameforge-local-worker" -or [version]$remoteHealth.version -lt $MinimumVersion) {
        throw "Local worker $($localHealth.version) is ready, but the public tunnel has not switched to $MinimumVersion. Check that the existing cloudflared tunnel still points to 127.0.0.1:8765."
    }
    $remoteCors = Test-DashboardCors -Url $TunnelUrl

    Write-Host ""
    Write-Host "FrameForge progress-enabled worker update succeeded." -ForegroundColor Green
    Write-Host "Local worker:  $($localHealth.version)"
    Write-Host "Tunnel worker: $($remoteHealth.version)"
    Write-Host "Dashboard CORS: $remoteCors"
    Write-Host "Saved story bibles: $($stories.story_bibles.Count)"
    Write-Host "Backed-up source files: $BackupDir"
    Write-Host "Your jobs, MP4s, SQLite database, cache, token, Piper voice model and GPU applications were not deleted."
    Write-Host "Keep the new worker PowerShell window and the existing Cloudflare Tunnel window open."
} catch {
    Write-Host ""
    Write-Host "FrameForge progress update failed: $($_.Exception.Message)" -ForegroundColor Red
    if ($BackupDir -and (Test-Path -LiteralPath $BackupDir -PathType Container) -and $FilesInstalled) {
        Write-Host "Restoring the previous Python source files from backup..." -ForegroundColor Yellow
        foreach ($name in $Files) {
            $backupPath = Join-Path $BackupDir ("frameforge\" + $name)
            $targetPath = Join-Path $WorkerRoot ("frameforge\" + $name)
            if (Test-Path -LiteralPath $backupPath -PathType Leaf) {
                Copy-Item -LiteralPath $backupPath -Destination $targetPath -Force
            }
        }
        Write-Host "Previous source files restored. Backup retained at $BackupDir"
        if ($WorkerWasStopped) {
            $powerShellPath = (Get-Process -Id $PID).Path
            if (-not $powerShellPath) { $powerShellPath = Join-Path $PSHOME "powershell.exe" }
            $arguments = '-NoExit -NoProfile -ExecutionPolicy Bypass -File "' + $RunScript + '"'
            Start-Process -FilePath $powerShellPath -ArgumentList $arguments -WorkingDirectory $WorkerRoot | Out-Null
            Write-Host "Restarted the restored worker source."
        }
    }
    throw
} finally {
    if (Test-Path -LiteralPath $StageRoot -PathType Container) {
        Remove-Item -LiteralPath $StageRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
