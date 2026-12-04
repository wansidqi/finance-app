# Local release APK build, collected under <repo root>/releases/<yyyy-MM-dd_HH-mm-ss>/<env>_<version>.apk
#   powershell -File scripts/build-apk.ps1 -Env development|preview|production [-AllArchs] [-SkipBuild]
# -SkipBuild only collects the APK already at android/app/build/outputs/apk/release.
param(
  [Parameter(Mandatory = $true)][ValidateSet('development', 'preview', 'production')][string]$Env,
  [switch]$AllArchs,
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
$mobile = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $mobile
$apkSrc = Join-Path $mobile 'android\app\build\outputs\apk\release\app-release.apk'

if (-not $SkipBuild) {
  # Only the development variant has its own package id (see app.config.js); preview/production share one.
  $wantDev = $Env -eq 'development'
  $gradle = Get-Content (Join-Path $mobile 'android\app\build.gradle') -Raw
  $isDev = $gradle -match "applicationId\s+'[^']*\.dev'"
  if (-not (Test-Path (Join-Path $mobile 'android')) -or $isDev -ne $wantDev) {
    Write-Host "Regenerating android/ for $Env (package id differs)..."
    Push-Location $mobile
    if ($wantDev) { $env:APP_VARIANT = 'development' } else { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue }
    npx expo prebuild --platform android --clean --no-install
    if ($LASTEXITCODE -ne 0) { throw 'prebuild failed' }
    Pop-Location
  }

  # Map repo root to a short drive to stay under Windows' 260-char path limit (native CMake build).
  $drive = 'M:'
  if (Test-Path "$drive\") { throw "$drive is already in use; free it or edit `$drive in this script." }
  subst $drive $repo
  try {
    Push-Location "$drive\mobile\android"
    if ($wantDev) { $env:APP_VARIANT = 'development' } else { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue }
    Remove-Item app\.cxx -Recurse -Force -ErrorAction SilentlyContinue
    $args = @('assembleRelease')
    if (-not $AllArchs) { $args += '-PreactNativeArchitectures=arm64-v8a' }
    & .\gradlew.bat @args
    if ($LASTEXITCODE -ne 0) { throw "gradle failed ($LASTEXITCODE)" }
  } finally {
    Pop-Location
    subst $drive /D
  }
}

if (-not (Test-Path $apkSrc)) { throw "No APK at $apkSrc" }
$version = (node -p "require('$($mobile -replace '\\','/')/package.json').version").Trim()
$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$outDir = Join-Path $repo "releases\$stamp"
New-Item -ItemType Directory -Force $outDir | Out-Null
$dest = Join-Path $outDir "${Env}_v$version.apk"
Copy-Item $apkSrc $dest
Write-Host "APK: $dest"
