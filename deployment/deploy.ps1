# Build scriptc-backend locally and deploy it to the Windows server over SSH.
#
# Usage (from the repo root):
#   powershell -ExecutionPolicy Bypass -File deployment/deploy.ps1
#   powershell -ExecutionPolicy Bypass -File deployment/deploy.ps1 -SkipBuild
#
# Relies on the local ~/.ssh/config entry `sidqi-server`.
#
# Deployment steps on the server:
#   1. stop the Servy service `finance server`
#   2. remove old rollback.exe
#   3. rename current server.exe -> rollback.exe
#   4. replace server.exe and .env from scriptc-backend/.env.production
#   5. start the service and check /health

param(
    [switch]$SkipBuild,
    [switch]$SkipTests,
    [string]$SshHost = 'sidqi-server',
    [string]$DeployDir = '',
    [string]$ServiceName = 'finance server',
    [string]$ServyCli = 'C:/Program Files/Servy/servy-cli.exe',
    [string]$HealthUrl = 'http://localhost:3000/health'
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir '..')).Path
$backendDir = Join-Path $repoRoot 'scriptc-backend'
$builtExe = Join-Path $repoRoot 'releases\scriptc\windows\server.exe'
$envFile = Join-Path $backendDir '.env.production'
# Relative to the SSH user's home on the server (no username baked in).
$stagingRemote = 'AppData/Local/Temp/finance-server-deploy'

if (-not (Test-Path -LiteralPath $envFile)) {
    throw "Missing production env file: $envFile"
}

if (-not $SkipBuild) {
    Push-Location $backendDir
    try {
        if (-not $SkipTests) {
            Write-Host 'Running typecheck...'
            npm run typecheck
            if ($LASTEXITCODE -ne 0) { throw 'Typecheck failed.' }

            Write-Host 'Running tests...'
            npm test
            if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }
        }

        Write-Host 'Building server.exe...'
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path -LiteralPath $builtExe)) {
    throw "Built executable not found: $builtExe"
}

function Invoke-RemotePowerShell([string]$ScriptText) {
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($ScriptText))
    & ssh -o BatchMode=yes $SshHost "powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand $encoded"
    if ($LASTEXITCODE -ne 0) {
        throw "Remote command failed with exit code $LASTEXITCODE."
    }
}

Write-Host "Preparing staging directory on $SshHost..."
Invoke-RemotePowerShell @"
`$ProgressPreference = 'SilentlyContinue'
`$ErrorActionPreference = 'Stop'
`$staging = Join-Path `$env:TEMP 'finance-server-deploy'
if (Test-Path -LiteralPath `$staging) { Remove-Item -LiteralPath `$staging -Recurse -Force }
New-Item -ItemType Directory -Force -Path `$staging | Out-Null
"@

Write-Host 'Uploading server.exe and .env...'
& scp -o BatchMode=yes $builtExe "${SshHost}:$stagingRemote/server.exe"
if ($LASTEXITCODE -ne 0) { throw 'scp server.exe failed.' }

& scp -o BatchMode=yes $envFile "${SshHost}:$stagingRemote/.env"
if ($LASTEXITCODE -ne 0) { throw 'scp .env failed.' }

$remoteScript = @'
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'

$DeployDir = '__DEPLOY_DIR__'
if (-not $DeployDir) { $DeployDir = Join-Path $env:USERPROFILE 'Desktop\tech\Finance' }
$StagingDir = Join-Path $env:TEMP 'finance-server-deploy'
$ServiceName = '__SERVICE_NAME__'
$ServyCli = '__SERVY_CLI__'
$HealthUrl = '__HEALTH_URL__'
$ServiceTimeoutSec = 30
$HealthTimeoutSec = 30

$serverExe = Join-Path $DeployDir 'server.exe'
$rollbackExe = Join-Path $DeployDir 'rollback.exe'
$envFile = Join-Path $DeployDir '.env'
$newServer = Join-Path $StagingDir 'server.exe'
$newEnv = Join-Path $StagingDir '.env'

foreach ($required in @($newServer, $newEnv)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "Missing staged file: $required"
    }
}

if (-not (Test-Path -LiteralPath $ServyCli)) {
    throw "Servy CLI not found: $ServyCli"
}

function Get-ServiceState {
    $out = (& $ServyCli status -n $ServiceName -q 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) {
        throw "servy-cli status failed: $out"
    }

    # Example: Service status for 'finance server': Running
    $match = [regex]::Match($out, ':\s*(\w+)\s*$')
    if (-not $match.Success) {
        throw "Unexpected servy-cli status output: $out"
    }
    return $match.Groups[1].Value
}

function Wait-ServiceState([string]$Expected, [int]$TimeoutSec) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    do {
        $state = Get-ServiceState
        if ($state -eq $Expected) {
            return
        }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)

    throw "Timed out waiting for service '$ServiceName' to become $Expected (last state: $state)."
}

$state = Get-ServiceState
if ($state -ne 'Stopped') {
    Write-Output "Stopping service '$ServiceName' (current state: $state)..."
    & $ServyCli stop -n $ServiceName -q
    if ($LASTEXITCODE -ne 0) {
        throw "servy-cli stop failed with exit code $LASTEXITCODE."
    }
    Wait-ServiceState -Expected 'Stopped' -TimeoutSec $ServiceTimeoutSec
}

$hadServer = Test-Path -LiteralPath $serverExe

# Keep the previous build as rollback.exe. Windows cannot rename over an
# existing file, so the old rollback must be removed first.
if (Test-Path -LiteralPath $rollbackExe) {
    Remove-Item -LiteralPath $rollbackExe -Force
}
if ($hadServer) {
    Rename-Item -LiteralPath $serverExe -NewName 'rollback.exe'
}

Copy-Item -LiteralPath $newServer -Destination $serverExe -Force
Copy-Item -LiteralPath $newEnv -Destination $envFile -Force

Write-Output "Starting service '$ServiceName'..."
& $ServyCli start -n $ServiceName -q
if ($LASTEXITCODE -ne 0) {
    throw "servy-cli start failed with exit code $LASTEXITCODE. The previous server is saved as rollback.exe."
}
Wait-ServiceState -Expected 'Running' -TimeoutSec $ServiceTimeoutSec

Write-Output "Checking $HealthUrl ..."
$deadline = (Get-Date).AddSeconds($HealthTimeoutSec)
$lastError = $null
do {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $HealthUrl -TimeoutSec 5
        if ($response.StatusCode -eq 200) {
            Write-Output $response.Content
            Write-Output 'Deployment finished successfully.'
            return
        }
        $lastError = "HTTP $($response.StatusCode)"
    } catch {
        $lastError = $_.Exception.Message
    }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)

throw "Service started, but the health check failed: $lastError. Previous server: $rollbackExe."
'@

$remoteScript = $remoteScript.Replace('__DEPLOY_DIR__', $DeployDir)
$remoteScript = $remoteScript.Replace('__SERVICE_NAME__', $ServiceName)
$remoteScript = $remoteScript.Replace('__SERVY_CLI__', $ServyCli)
$remoteScript = $remoteScript.Replace('__HEALTH_URL__', $HealthUrl)

# Upload the deploy logic as a file instead of passing it through
# `powershell -EncodedCommand` on the command line (cmd.exe has an ~8 KB limit).
$localRemoteScript = Join-Path $env:TEMP 'finance-server-remote-deploy.ps1'
[IO.File]::WriteAllText($localRemoteScript, $remoteScript, [Text.UTF8Encoding]::new($false))
& scp -o BatchMode=yes $localRemoteScript "${SshHost}:$stagingRemote/deploy.ps1"
if ($LASTEXITCODE -ne 0) { throw 'scp deploy.ps1 failed.' }

try {
    Invoke-RemotePowerShell @"
`$ProgressPreference = 'SilentlyContinue'
`$ErrorActionPreference = 'Stop'
`$staging = Join-Path `$env:TEMP 'finance-server-deploy'
& (Join-Path `$staging 'deploy.ps1')
"@
} finally {
    # Best-effort cleanup of the temp staging folder.
    try {
        Invoke-RemotePowerShell @"
`$ProgressPreference = 'SilentlyContinue'
`$staging = Join-Path `$env:TEMP 'finance-server-deploy'
Remove-Item -LiteralPath `$staging -Recurse -Force -ErrorAction SilentlyContinue
"@
    } catch {
        Write-Warning "Could not clean up staging directory: $_"
    }
    Remove-Item -LiteralPath $localRemoteScript -Force -ErrorAction SilentlyContinue
}
