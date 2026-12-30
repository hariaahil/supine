[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repository = "hariaahil/supine"
$Branch = "feature/3d-video-creator-studio"
$ApiBase = "https://api.github.com/repos/$Repository"
$RawBase = "https://raw.githubusercontent.com/$Repository"
$Headers = @{
    Accept = "application/vnd.github+json"
    "User-Agent" = "FrameForge-Worker-Installer"
}

if ($env:FRAMEFORGE_DATA_DIR) {
    $DataRoot = [System.IO.Path]::GetFullPath($env:FRAMEFORGE_DATA_DIR)
} else {
    $DataRoot = Join-Path $HOME ".frameforge"
}
$InstallDir = Join-Path $DataRoot "worker"
$VenvDir = Join-Path $InstallDir ".venv"
$BackupRoot = Join-Path $DataRoot "backups"
$StageRoot = Join-Path $env:TEMP ("FrameForgeWorkerUpdate-" + [guid]::NewGuid().ToString("N"))
$StageWorker = Join-Path $StageRoot "worker"
$BackupDir = $null
$InstallTouched = $false

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Assert-LastExitCode([string]$Action) {
    if ($LASTEXITCODE -ne 0) {
        throw "$Action failed with exit code $LASTEXITCODE."
    }
}

function Get-WorkerHealth {
    try {
        return Invoke-RestMethod -Uri "http://127.0.0.1:8765/health" -TimeoutSec 3
    } catch {
        return $null
    }
}

function Stop-ExistingFrameForgeWorker {
    $listeners = @(Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -eq 0) { return }

    $health = Get-WorkerHealth
    if (-not $health -or $health.service -ne "frameforge-local-worker") {
        throw "Port 8765 is occupied by another service. Nothing was stopped. Close that service and rerun this installer."
    }

    $tokenPath = Join-Path $DataRoot "worker.token"
    if (-not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
        throw "The current FrameForge worker is running, but its token file is missing. Stop it manually after checking its job state, then rerun."
    }

    $token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
    $headers = @{ Authorization = "Bearer $token" }
    try {
        $jobResponse = Invoke-RestMethod -Uri "http://127.0.0.1:8765/jobs" -Headers $headers -TimeoutSec 8
    } catch {
        throw "Could not inspect existing worker jobs safely. Nothing was stopped. Resolve the worker API/token issue and rerun."
    }

    $activeJobs = @($jobResponse.jobs | Where-Object { $_.status -in @("queued", "running") })
    if ($activeJobs.Count -gt 0) {
        $ids = ($activeJobs | ForEach-Object { $_.id }) -join ", "
        throw "A production job is still queued or running ($ids). Let it finish before updating; no process was stopped."
    }

    foreach ($listener in $listeners) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)" -ErrorAction SilentlyContinue
        if (-not $process -or $process.Name -notmatch "^python(w|3(\.\d+)?)?\.exe$" -or $process.CommandLine -notmatch "uvicorn.*frameforge\.server:app") {
            throw "The FrameForge port is owned by a process that could not be positively identified as the local worker. Nothing was stopped."
        }
        Write-Host "Stopping idle FrameForge worker process $($listener.OwningProcess) (version $($health.version))..."
        Stop-Process -Id $listener.OwningProcess -ErrorAction Stop
    }

    $deadline = (Get-Date).AddSeconds(15)
    do {
        Start-Sleep -Milliseconds 500
        $stillListening = @(Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue)
    } while ($stillListening.Count -gt 0 -and (Get-Date) -lt $deadline)
    if ($stillListening.Count -gt 0) {
        throw "The old FrameForge worker did not release port 8765. Close its terminal and rerun."
    }
}

try {
    Write-Host "FrameForge Local Worker updater" -ForegroundColor Green
    Write-Host "This updates worker code only. Your jobs, MP4 files, cache, token and GPU applications stay in the data directory."

    Write-Step "Resolve the production GitHub commit"
    $branchInfo = Invoke-RestMethod -Uri "$ApiBase/branches/$Branch" -Headers $Headers -TimeoutSec 30
    $CommitSha = [string]$branchInfo.commit.sha
    if ($CommitSha -notmatch "^[0-9a-f]{40}$") {
        throw "GitHub did not return a valid production commit SHA."
    }
    Write-Host "Production commit: $CommitSha"

    Write-Step "Download worker source into a temporary staging folder"
    New-Item -ItemType Directory -Path $StageWorker -Force | Out-Null

    # Use the GitHub Contents API instead of the Git Trees API. This avoids
    # inconsistent 404 responses from the tree endpoint on some Windows networks.
    function Add-GitHubDirectoryFiles {
        param(
            [Parameter(Mandatory = $true)][string]$RepositoryPath,
            [Parameter(Mandatory = $true)][AllowEmptyCollection()][System.Collections.Generic.List[object]]$Results
        )

        $encodedPath = ($RepositoryPath -split "/") | ForEach-Object { [uri]::EscapeDataString($_) }
        $contentsPath = $encodedPath -join "/"
        $contentsUri = "$ApiBase/contents/$contentsPath" + "?ref=$CommitSha"
        $listing = @(Invoke-RestMethod -Uri $contentsUri -Headers $Headers -TimeoutSec 30)

        if ($listing.Count -eq 0) {
            throw "GitHub returned an empty directory listing for $RepositoryPath."
        }

        foreach ($item in $listing) {
            if ($item.type -eq "dir") {
                Add-GitHubDirectoryFiles -RepositoryPath ([string]$item.path) -Results $Results
            } elseif ($item.type -eq "file" -and $item.download_url) {
                if (-not ([string]$item.path).StartsWith("worker/")) {
                    throw "GitHub returned a path outside worker/: $($item.path)"
                }
                [void]$Results.Add($item)
            }
        }
    }

    Write-Step "List worker source files from the pinned GitHub commit"
    $files = New-Object 'System.Collections.Generic.List[object]'
    Add-GitHubDirectoryFiles -RepositoryPath "worker" -Results $files
    if ($files.Count -lt 5) {
        throw "GitHub returned only $($files.Count) worker files; refusing a partial install."
    }

    foreach ($entry in $files) {
        $relative = ([string]$entry.path).Substring(7).Replace("/", [System.IO.Path]::DirectorySeparatorChar)
        if ([System.IO.Path]::IsPathRooted($relative) -or $relative -match "(^|[\\/])\.\.([\\/]|$)") {
            throw "Unsafe path returned by GitHub: $($entry.path)"
        }

        $destination = Join-Path $StageWorker $relative
        $parent = Split-Path -Parent $destination
        New-Item -ItemType Directory -Path $parent -Force | Out-Null

        $expectedRawPrefix = "$RawBase/$CommitSha/"
        $downloadUri = [string]$entry.download_url
        if (-not $downloadUri.StartsWith($expectedRawPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "GitHub returned an unexpected or unpinned download URL for $($entry.path)."
        }
        Invoke-WebRequest -Uri $downloadUri -OutFile $destination -UseBasicParsing -TimeoutSec 60 -Headers @{ "User-Agent" = "FrameForge-Worker-Installer" }
    }

    $required = @("run-worker.ps1", "requirements.txt", "frameforge/server.py", "frameforge/story_continuity.py")
    foreach ($name in $required) {
        if (-not (Test-Path -LiteralPath (Join-Path $StageWorker $name) -PathType Leaf)) {
            throw "The downloaded worker is missing $name."
        }
    }

    $serverSource = Get-Content -LiteralPath (Join-Path $StageWorker "frameforge/server.py") -Raw
    $versionMatch = [regex]::Match($serverSource, 'WORKER_VERSION\s*=\s*"(?<version>\d+\.\d+\.\d+)"')
    if (-not $versionMatch.Success) {
        throw "Could not read WORKER_VERSION from the downloaded worker."
    }
    $WorkerVersion = [version]$versionMatch.Groups["version"].Value
    if ($WorkerVersion -lt [version]"0.4.2") {
        throw "GitHub returned worker $WorkerVersion; Director Mode requires 0.4.2 or newer."
    }
    Write-Host "Downloaded worker version: $WorkerVersion ($($files.Count) files)"

    Write-Step "Check the current worker and protect active production jobs"
    Stop-ExistingFrameForgeWorker

    Write-Step "Back up current worker code, preserving its Python environment"
    New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null
    New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
    if (Test-Path -LiteralPath $InstallDir -PathType Container) {
        $BackupDir = Join-Path $BackupRoot ("worker-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
        New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
        Get-ChildItem -LiteralPath $InstallDir -Force | Where-Object { $_.Name -ne ".venv" } | ForEach-Object {
            Copy-Item -LiteralPath $_.FullName -Destination $BackupDir -Recurse -Force
        }
    }
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null

    Write-Step "Install worker 0.4.2+ without touching user data"
    Get-ChildItem -LiteralPath $InstallDir -Force | Where-Object { $_.Name -ne ".venv" } | ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Recurse -Force
    }
    $InstallTouched = $true
    Get-ChildItem -LiteralPath $StageWorker -Force | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $InstallDir -Recurse -Force
    }

    Write-Step "Prepare the worker Python environment"
    if (-not (Test-Path -LiteralPath (Join-Path $VenvDir "Scripts/python.exe") -PathType Leaf)) {
        $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
        if ($pyLauncher) {
            & $pyLauncher.Source -3 -m venv $VenvDir
        } else {
            $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
            if (-not $pythonCommand) {
                throw "Python 3 is required. Install Python 3.11 or 3.12 from python.org, reopen PowerShell, then rerun this command."
            }
            & $pythonCommand.Source -m venv $VenvDir
        }
        Assert-LastExitCode "Creating the worker virtual environment"
    }

    $PythonExe = Join-Path $VenvDir "Scripts/python.exe"
    if (-not (Test-Path -LiteralPath $PythonExe -PathType Leaf)) {
        throw "The worker Python virtual environment was not created correctly."
    }
    & $PythonExe -m pip install --disable-pip-version-check --upgrade pip
    Assert-LastExitCode "Updating pip"
    & $PythonExe -m pip install --disable-pip-version-check -r (Join-Path $InstallDir "requirements.txt")
    Assert-LastExitCode "Installing FrameForge worker dependencies"
    & $PythonExe -m compileall -q (Join-Path $InstallDir "frameforge")
    Assert-LastExitCode "Compiling the worker Python modules"

    Write-Step "Start the updated worker in a separate PowerShell window"
    $env:FRAMEFORGE_DATA_DIR = $DataRoot
    $startScript = Join-Path $InstallDir "run-worker.ps1"
    $powerShellPath = (Get-Process -Id $PID).Path
    if (-not $powerShellPath) {
        $powerShellPath = Join-Path $PSHOME "powershell.exe"
    }
    $argumentLine = '-NoExit -NoProfile -ExecutionPolicy Bypass -File "' + $startScript + '"'
    Start-Process -FilePath $powerShellPath -ArgumentList $argumentLine -WorkingDirectory $InstallDir | Out-Null

    Write-Step "Verify the running worker and Director Mode API"
    $health = $null
    $deadline = (Get-Date).AddSeconds(45)
    do {
        Start-Sleep -Seconds 1
        $health = Get-WorkerHealth
    } while ((-not $health -or $health.service -ne "frameforge-local-worker") -and (Get-Date) -lt $deadline)

    if (-not $health -or $health.service -ne "frameforge-local-worker") {
        throw "The worker did not become healthy within 45 seconds. Check the new worker PowerShell window."
    }
    if ([version]$health.version -lt [version]"0.4.2") {
        throw "The running worker reports version $($health.version), not 0.4.2+."
    }

    $tokenPath = Join-Path $DataRoot "worker.token"
    if (-not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
        throw "The worker is running but its bearer token file was not created."
    }
    $token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
    $storyResponse = Invoke-RestMethod -Uri "http://127.0.0.1:8765/story-bibles" -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 8
    if (-not $storyResponse -or -not $storyResponse.PSObject.Properties["story_bibles"]) {
        throw "The worker health check passed, but the Director Mode story-bible endpoint did not return the expected response."
    }
    $openApi = Invoke-RestMethod -Uri "http://127.0.0.1:8765/openapi.json" -TimeoutSec 8
    if ($openApi.paths.PSObject.Properties.Name -notcontains "/jobs/{job_id}/events") {
        throw "The worker started but its Live Studio event route is missing."
    }

    Write-Host ""
    Write-Host "FrameForge Local Worker update completed successfully." -ForegroundColor Green
    Write-Host "Worker version: $($health.version)"
    Write-Host "Production commit: $CommitSha"
    Write-Host "Story-bible API: available"
    Write-Host "Live Studio event API: available"
    Write-Host "Your existing jobs, MP4 files, cache, worker token and GPU applications remain in place."
    if ($BackupDir) {
        Write-Host "Code backup: $BackupDir"
    }
    Write-Host "Keep the new worker PowerShell window open. Your Cloudflare Tunnel must also be running if you connect through the tunnel URL."
} catch {
    Write-Host ""
    Write-Host "FrameForge worker update failed: $($_.Exception.Message)" -ForegroundColor Red
    if ($InstallTouched -and $BackupDir -and (Test-Path -LiteralPath $BackupDir -PathType Container)) {
        Write-Host "Restoring the previous worker code from the backup..." -ForegroundColor Yellow
        Get-ChildItem -LiteralPath $InstallDir -Force | Where-Object { $_.Name -ne ".venv" } | ForEach-Object {
            Remove-Item -LiteralPath $_.FullName -Recurse -Force
        }
        Get-ChildItem -LiteralPath $BackupDir -Force | ForEach-Object {
            Copy-Item -LiteralPath $_.FullName -Destination $InstallDir -Recurse -Force
        }
        Write-Host "Previous worker code restored. Backup: $BackupDir"
    } elseif ($InstallTouched) {
        Write-Host "This was a first install; no previous worker code backup existed." -ForegroundColor Yellow
    }
    throw
} finally {
    if (Test-Path -LiteralPath $StageRoot -PathType Container) {
        Remove-Item -LiteralPath $StageRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
