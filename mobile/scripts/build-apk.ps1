# Local APK build, collected as <repo root>/releases/<env>/<env>_v<version>.apk
#   powershell -File mobile/scripts/build-apk.ps1 -Env development|preview|production [-Release] [-AllArchs] [-SkipBuild]
# -Env development builds a DEBUG (dev-client) APK that loads JS from Metro; pass -Release for a bundled release build.
# preview/production are always release builds. Every build is signed with the EAS keystore (credentials.json).
# -SkipBuild only collects the APK already built for that build type.
param(
  [Parameter(Mandatory = $true)][ValidateSet('development', 'preview', 'production')][string]$Env,
  [switch]$Release,
  [switch]$AllArchs,
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
$mobile = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $mobile
$debugBuild = ($Env -eq 'development') -and -not $Release
$buildType = if ($debugBuild) { 'debug' } else { 'release' }
$apkSrc = Join-Path $mobile "android\app\build\outputs\apk\$buildType\app-$buildType.apk"

if (-not $SkipBuild) {
  # Only the development variant has its own package id (see app.config.js); preview/production share one.
  $wantDev = $Env -eq 'development'
  $gradleFile = Join-Path $mobile 'android\app\build.gradle'
  $needPrebuild = $true
  if (Test-Path $gradleFile) {
    $isDev = (Get-Content $gradleFile -Raw) -match "applicationId\s+'[^']*\.dev'"
    $needPrebuild = $isDev -ne $wantDev
  }

  # Map repo root to a short drive to stay under Windows' 260-char path limit (native CMake build).
  # Prebuild AND gradle both run from it: autolinking records absolute paths, and mixing C:\ and M:\ breaks codegen.
  $drive = 'M:'
  if (Test-Path "$drive\") { throw "$drive is already in use; free it or edit `$drive in this script." }
  subst $drive $repo
  try {
    if ($wantDev) { $env:APP_VARIANT = 'development' } else { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue }
    if ($needPrebuild) {
      Write-Host "Regenerating android/ for $Env (package id differs)..."
      Push-Location "$drive\mobile"
      npx expo prebuild --platform android --clean --no-install
      $code = $LASTEXITCODE
      Pop-Location
      if ($code -ne 0) { throw 'prebuild failed' }
    }
    # Codegen must run from the real C:\ path: node resolves M:\ back to C:\ in autolinking output, and
    # codegen fails on mixed roots. Results are reused by the M:\ build below.
    Push-Location "$mobile\android"
    & .\gradlew.bat generateCodegenSchemaFromJavaScript generateCodegenArtifactsFromSchema '-PreactNativeArchitectures=arm64-v8a' --console=plain
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) { throw "codegen failed ($code)" }

    Push-Location "$drive\mobile\android"
    Remove-Item app\.cxx -Recurse -Force -ErrorAction SilentlyContinue
    # Sign with the EAS keystore (same key as EAS builds, so installs update in place over EAS-built apps).
    # Get it with: npx eas-cli credentials -p android -> credentials.json -> Download credentials from EAS.
    $signFile = Join-Path $mobile 'credentials.json'
    if (-not (Test-Path $signFile)) { throw 'Missing mobile/credentials.json (see the comment above this line for how to download it)' }
    Write-Host "Signing with $signFile"
    $task = if ($debugBuild) { 'assembleDebug' } else { 'assembleRelease' }
    $gargs = @($task, '-I', (Join-Path $mobile 'scripts\release-signing.init.gradle'), "-PreleaseSigningFile=$signFile")
    if (-not $AllArchs) { $gargs += '-PreactNativeArchitectures=arm64-v8a' }
    & .\gradlew.bat @gargs
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) { throw "gradle failed ($code)" }
  } finally {
    Set-Location $repo
    subst $drive /D
  }
}

if (-not (Test-Path $apkSrc)) { throw "No APK at $apkSrc" }
# Version = the app's own version (app.config.js, same as Android versionName). Layout:
#   releases/<env>/<env>_v<version>.apk, and a repeat build of the same version gets -2, -3, ...
$version = (node -p "require('$($mobile -replace '\\','/')/app.config.js').expo.version").Trim()
$outDir = Join-Path $repo "releases\$Env"
New-Item -ItemType Directory -Force $outDir | Out-Null
$dest = Join-Path $outDir "${Env}_v$version.apk"
$n = 2
while (Test-Path $dest) { $dest = Join-Path $outDir "${Env}_v$version-$n.apk"; $n++ }
Copy-Item $apkSrc $dest
Write-Host "APK: $dest"

# Show which key signed it (non-fatal).
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$apksigner = Get-ChildItem (Join-Path $sdk 'build-tools') -Recurse -Filter apksigner.bat -ErrorAction SilentlyContinue | Sort-Object FullName | Select-Object -Last 1
if ($apksigner) { & $apksigner.FullName verify --print-certs $dest | Select-String 'SHA-1|SHA-256' }
