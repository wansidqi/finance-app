<#
.SYNOPSIS
  Build the scriptc-backend Docker image and deploy it to the
  QNAP NAS over SSH + Docker Compose.

.DESCRIPTION
  One-command production deploy from this Windows PC. Docker on this machine
  lives in WSL2 Ubuntu (root), so the build/export steps run there; the NAS
  only ever LOADs the prebuilt image (no build on the NAS — the Dockerfile's
  arm64 path cross-compiles via zig on an x86_64 builder).

  Steps: preflight (.env + Docker checks) -> buildx build for the NAS arch ->
  docker save + SHA256 into releases/docker/ (verified non-empty) ->
  SSH connectivity preflight -> scp tar + compose files + .env +
  deploy-remote.sh to the NAS -> ssh deploy-remote.sh (load + compose up +
  in-container /health poll) -> verify GET http://<NAS>:<port>/health
  from this PC. Every stage fails fast with a named error and stops the
  deploy instead of continuing half-done. There is deliberately no local
  smoke test: an arm64 image cannot run on this x86 PC without QEMU, so
  the NAS-side health poll is the post-deploy verification.

  App config is scriptc-backend/.env.production (production values — the
  single source of secrets), uploaded AS-IS as <RemoteDir>/.env on the NAS
  (renamed on upload; the NAS file is always called .env).
  Compose pins S3_BUCKET=finance and S3_BASE_URL=https://s3.sidqi.me;
  S3_API_KEY must be set in .env.production (receipt/vault bytes live in
  that bucket). Placeholder DATABASE_URL values are refused outside
  -DryRun. Host networking on the NAS
  (docker-compose.host.yml) means localhost/127.0.0.1 DATABASE_URL in
  .env reaches the NAS's own MySQL directly.

.PARAMETER Arch
  NAS CPU architecture: amd64 (uname -m x86_64) or arm64 (aarch64).
  Default amd64.

.PARAMETER Tag
  Image tag. Default: short git SHA of HEAD, else a timestamp.

.PARAMETER NasHost
  SSH target on the NAS. Default 'qnapNas' — the alias in this PC's
  ~/.ssh/config (HostName/User/IdentityFile). Pass user@host only to
  override the alias.

.PARAMETER RemoteDir
  Deploy directory on the NAS (compose files, .env, tar land here).
  Default /share/CACHEDEV1_DATA/appdata/Finance — CACHEDEV1_DATA is the
  default first-pool mount on QNAP (the GUI shows the same folder as
  /appdata/Finance). If `ls /share` shows a different pool mount name,
  use that instead.

.PARAMETER DryRun
  Build and export the tar as usual, but only PRINT the
  scp/ssh commands instead of transferring/deploying. Env placeholder
  checks become warnings.

.EXAMPLE
  powershell -File scriptc-backend/scripts/deploy/deploy.ps1 -Arch arm64
#>
param(
  [ValidateSet('amd64', 'arm64')][string]$Arch = 'amd64',
  [string]$Tag,
  [string]$NasHost = 'qnapNas',
  [string]$RemoteDir = '/share/CACHEDEV1_DATA/appdata/Finance',
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'

$backend = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$repo = Split-Path -Parent $backend

function ConvertTo-WslPath([string]$WinPath) {
  $drive = $WinPath.Substring(0, 1).ToLowerInvariant()
  $rest = ($WinPath.Substring(2) -replace '\\', '/')
  return "/mnt/$drive/$rest"
}

function Invoke-WslBashScript([string]$ScriptText, [string]$What) {
  # Base64-encode so multi-line bash survives wsl.exe argument passing intact.
  $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($ScriptText))
  & wsl -d Ubuntu -u root -- bash -lc "echo $b64 | base64 -d | bash"
  if ($LASTEXITCODE -ne 0) { throw "$What failed with exit code $LASTEXITCODE (see output above)" }
}

function Read-DotEnvFile([string]$Path) {
  $map = @{}
  foreach ($line in Get-Content $Path) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $eq = $t.IndexOf('=')
    if ($eq -le 0) { continue }
    $k = $t.Substring(0, $eq).Trim()
    $v = $t.Substring($eq + 1).Trim()
    if ($v.Length -ge 2) {
      $first = $v[0]; $last = $v[$v.Length - 1]
      if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
        $v = $v.Substring(1, $v.Length - 2)
      }
    }
    $map[$k] = $v
  }
  return $map
}

$backendWsl = ConvertTo-WslPath $backend
$releasesWsl = ConvertTo-WslPath (Join-Path $repo 'releases\docker')

function Resolve-BashTokens([string]$Text) {
  return $Text.Replace('__APPDIR__', $backendWsl).Replace('__RELEASEDIR__', $releasesWsl).Replace('__ARCH__', $Arch).Replace('__TAG__', $Tag)
}

# --- Tag --------------------------------------------------------------------
if (-not $Tag) {
  $Tag = (& git -C $repo rev-parse --short HEAD 2>$null)
  if ($LASTEXITCODE -ne 0 -or -not $Tag) { $Tag = Get-Date -Format 'yyyyMMdd-HHmmss' }
  $Tag = "$Tag".Trim()
}
if ($Tag -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw "Invalid -Tag '$Tag' (letters, digits, . _ - only)" }

Write-Host "Image: finance-server:$Tag (linux/$Arch)"
$dirty = & git -C $repo status --porcelain -- scriptc-backend 2>$null
if ($dirty) { Write-Warning "Uncommitted changes under scriptc-backend - the Docker build uses the working tree, not git HEAD." }

# --- App config: read .env.production as-is (values are never printed) ----------
# Production env on this PC; uploaded unchanged but RENAMED to .env on the
# NAS (compose env_file + interpolation expect that name there).
# Compose pins S3_BUCKET/S3_BASE_URL; host networking makes its localhost
# DATABASE_URL reach NAS MySQL. Here we only sanity-check it and read
# PORT for the final verify URL.
$strict = -not $DryRun
function Assert-EnvNotBad([bool]$Bad, [string]$Msg) {
  if ($Bad) { if ($script:strict) { throw $Msg } else { Write-Warning $Msg } }
}
$mainEnvFile = Join-Path $backend '.env.production'
if (-not (Test-Path $mainEnvFile)) {
  throw "scriptc-backend/.env.production not found - create it from .env.example with production values (e.g. copy .env and edit DATABASE_URL), then rerun."
}
$envMap = Read-DotEnvFile $mainEnvFile
Write-Host "Read app config from .env.production ($($envMap.Count) keys) - will be uploaded as .env on the NAS"

$dbUrl = $envMap['DATABASE_URL']
Assert-EnvNotBad ([string]::IsNullOrWhiteSpace($dbUrl)) 'DATABASE_URL is missing/empty in .env.production.'
if ($dbUrl) {
  $dbMatch = [regex]::Match($dbUrl, '^(?<head>[^@]*@)(?<host>[^:/?#]+)(?<tail>.*)$')
  Assert-EnvNotBad (-not $dbMatch.Success) 'DATABASE_URL in .env.production does not look like mysql://user:pass@host:port/db - refusing to guess.'
  Assert-EnvNotBad ($dbUrl -match 'change-me|192\.0\.2\.|<[^>]+>') 'DATABASE_URL in .env.production still contains a placeholder value - set the real credentials in .env.production.'
  if ($dbMatch.Success) { Write-Host "DATABASE_URL host: $($dbMatch.Groups['host'].Value) (kept as-is; NAS host networking reaches NAS MySQL on loopback)" }
}
if (-not $envMap['STORE_ENCRYPTION_KEY']) { Write-Warning 'STORE_ENCRYPTION_KEY empty/absent in .env.production: receipt/vault bytes stored plaintext (legacy behaviour). Set it (openssl rand -hex 32) and back it up separately if you want encryption at rest.' }
$s3Key = $envMap['S3_API_KEY']
Assert-EnvNotBad ([string]::IsNullOrWhiteSpace($s3Key)) 'S3_API_KEY is missing/empty in .env.production: receipt/vault file access fails without the object-storage API key (see .env.example).'
if ($s3Key) { Assert-EnvNotBad ($s3Key.Length -lt 16) 'S3_API_KEY in .env.production is shorter than 16 characters - the object-storage service requires at least 16.' }
if (-not $envMap['GOOGLE_AI_API_KEY']) { Write-Warning 'GOOGLE_AI_API_KEY empty/absent in .env.production: nisab Gemini fallback disabled.' }
if (-not $envMap['ADMIN_REFRESH_SECRET']) { Write-Warning 'ADMIN_REFRESH_SECRET empty/absent in .env.production: POST /api/zakat/nisab-states/refresh disabled.' }
$hostPort = if ($envMap['PORT']) { $envMap['PORT'] } else { '3000' }
$envFile = $mainEnvFile

# --- WSL preflight -------------------------------------------------------------
$preflight = @'
set -euo pipefail
command -v docker >/dev/null || { echo 'ERROR: docker not found in WSL Ubuntu.' >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo 'ERROR: Docker daemon not reachable in WSL Ubuntu (is the daemon running?).' >&2; exit 1; }
docker version --format 'docker server {{.Server.Version}}'
docker buildx version >/dev/null 2>&1 || { echo 'ERROR: docker buildx not available in WSL Ubuntu.' >&2; exit 1; }
docker buildx version | head -n 1
'@
Invoke-WslBashScript $preflight 'WSL preflight'

# --- Build ---------------------------------------------------------------------
$build = @'
set -euo pipefail
cd '__APPDIR__'
docker buildx build --platform linux/__ARCH__ -t finance-server:__TAG__ -t finance-server:latest --load .
actual="$(docker image inspect finance-server:__TAG__ --format '{{.Architecture}}')"
echo "built finance-server:__TAG__ arch=$actual"
[ "$actual" = '__ARCH__' ] || { echo "ERROR: built arch $actual != __ARCH__" >&2; exit 1; }
'@
Invoke-WslBashScript (Resolve-BashTokens $build) 'Docker build'

# (No local smoke test: an arm64 image cannot run on this x86 PC without
# QEMU; the NAS-side health poll in deploy-remote.sh verifies the deploy.)

# --- Export tar + SHA256 to releases/docker/ -------------------------------------
$save = @'
set -euo pipefail
actual="$(docker image inspect finance-server:__TAG__ --format '{{.Architecture}}')"
[ "$actual" = '__ARCH__' ] || { echo "ERROR: arch $actual != __ARCH__, refusing to export" >&2; exit 1; }
mkdir -p '__RELEASEDIR__'
docker save finance-server:__TAG__ -o '__RELEASEDIR__/finance-server-linux-__ARCH__.tar'
cd '__RELEASEDIR__'
sha256sum 'finance-server-linux-__ARCH__.tar' > 'finance-server-linux-__ARCH__.tar.sha256'
sha256sum -c 'finance-server-linux-__ARCH__.tar.sha256'
ls -lh 'finance-server-linux-__ARCH__.tar' 'finance-server-linux-__ARCH__.tar.sha256'
'@
Invoke-WslBashScript (Resolve-BashTokens $save) 'Export image tar'

$tarWin = Join-Path $repo "releases\docker\finance-server-linux-$Arch.tar"
$shaWin = "$tarWin.sha256"
if (-not (Test-Path $tarWin) -or (Get-Item $tarWin).Length -eq 0) { throw "Export failed: image tar missing or empty at $tarWin" }
if (-not (Test-Path $shaWin)) { throw "Export failed: checksum file missing at $shaWin" }
$shaText = (Get-Content $shaWin -Raw).Trim()
Write-Host "Exported: $tarWin"
Write-Host "SHA256:   $shaText"

# --- Transfer + deploy on the NAS --------------------------------------------------
$NasHostDisplay = if ($NasHost) { $NasHost } else { '<user@NAS>' }
Write-Host "`n--- Deploy to $NasHostDisplay ($RemoteDir) ---"
if ($DryRun) {
  Write-Host 'DRY RUN - would run:'
  Write-Host "  ssh $NasHostDisplay `"mkdir -p '$RemoteDir'`""
  Write-Host "  scp `"$envFile`" `"${NasHostDisplay}:$RemoteDir/.env`""
  Write-Host "  scp `"$tarWin`" `"$shaWin`" `"$(Join-Path $backend 'docker-compose.yml')`" `"$(Join-Path $backend 'docker-compose.host.yml')`" `"$(Join-Path $PSScriptRoot 'deploy-remote.sh')`" `"${NasHostDisplay}:$RemoteDir/`""
  Write-Host "  ssh $NasHostDisplay `"bash '$RemoteDir/deploy-remote.sh' $Arch $Tag`""
  Write-Host 'DRY RUN done: image built/exported only - nothing was transferred or deployed.'
  return
}
if (-not $NasHost) { throw '-NasHost must not be empty (default: qnapNas SSH alias from ~/.ssh/config), or pass -DryRun to only build/export.' }

# SSH connectivity preflight: fail here with a clear message instead of
# halfway through the upload. BatchMode = key auth only, never hangs on
# a password prompt; 10s timeout bounds an unreachable NAS.
& ssh -o BatchMode=yes -o ConnectTimeout=10 $NasHost "exit" 2>$null
if ($LASTEXITCODE -ne 0) { throw "Cannot SSH to '$NasHost' (key auth, 10s timeout). Check the NAS is reachable (LAN/Tailscale), the qnapNas alias in ~/.ssh/config, and that this PC's key is authorized there. Nothing was uploaded." }

& ssh $NasHost "mkdir -p '$RemoteDir'"
if ($LASTEXITCODE -ne 0) { throw "ssh mkdir -p '$RemoteDir' on $NasHost failed (exit $LASTEXITCODE)" }

# Env file first, renamed on arrival: .env.production (PC) -> .env (NAS).
& scp $envFile "${NasHost}:$RemoteDir/.env"
if ($LASTEXITCODE -ne 0) { throw "scp .env.production -> ${NasHost}:$RemoteDir/.env failed (exit $LASTEXITCODE). Nothing was deployed." }

& scp $tarWin $shaWin (Join-Path $backend 'docker-compose.yml') (Join-Path $backend 'docker-compose.host.yml') (Join-Path $PSScriptRoot 'deploy-remote.sh') "${NasHost}:$RemoteDir/"
if ($LASTEXITCODE -ne 0) { throw "scp to ${NasHost}:$RemoteDir/ failed (exit $LASTEXITCODE)" }

& ssh $NasHost "bash '$RemoteDir/deploy-remote.sh' $Arch $Tag"
if ($LASTEXITCODE -ne 0) { throw "remote deploy failed (exit $LASTEXITCODE) - see output above; the rollback hint is printed by deploy-remote.sh" }

# --- Verify from this PC -------------------------------------------------------------
$verifyHost = (($NasHost -split '@')[-1] -split ':')[0]
if ($NasHost -notmatch '@') {
  # SSH config alias (default qnapNas): resolve HostName locally (ssh -G
  # does not connect) so the verify URL uses the real hostname/IP.
  $hostnameLine = & ssh -G $NasHost 2>$null | Where-Object { $_ -match '^hostname ' } | Select-Object -First 1
  if ($hostnameLine -match '^hostname (\S+)') { $verifyHost = $Matches[1] }
}
$url = "http://${verifyHost}:${hostPort}/health"
try {
  $resp = Invoke-RestMethod -Uri $url -TimeoutSec 10
  Write-Host "Verified from this PC: GET $url -> ok=$($resp.ok) app=$($resp.app)"
} catch {
  Write-Warning "Deploy succeeded on the NAS (its loopback /health passed), but $url is unreachable from this PC: $($_.Exception.Message). Check QuFirewall allows port $hostPort on the LAN/Tailscale interface and that the NAS has a static IP or DHCP reservation."
}

Write-Host "`nDone. finance-server:$Tag deployed to ${NasHost}:$RemoteDir (port $hostPort)."
Write-Host "Rollback on the NAS (in $RemoteDir): IMAGE_TAG=<previous-tag> IMAGE_ARCH=$Arch docker compose -f docker-compose.yml -f docker-compose.host.yml up -d --no-build (deploy-remote.sh prints the exact previous tag)"
