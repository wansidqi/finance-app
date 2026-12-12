# Local APK build, collected as <repo root>/releases/<env>/<env>_v<version>.apk
#   powershell -File mobile/scripts/build-apk.ps1 -Env development|preview|production [-Release] [-AllArchs] [-SkipBuild] [-ServerUrl http://<ip>:3000]
# -Env development builds a DEBUG (dev-client) APK that loads JS from Metro; pass -Release for a bundled release build.
# preview/production are always release builds and share the production package; server mode is available
# in both. -Env preview|production bakes in the PRODUCTION data-server address: -ServerUrl, else
# EXPO_PUBLIC_DATA_API_URL, else the NAS's Tailscale MagicDNS name
# http://nas-nazri-arch.tail17f198.ts.net:3000 (stable across DHCP/reboots; the phone needs the Tailscale
# app connected). -Env development bakes the DEV address (this PC, http://rog.tail17f198.ts.net:3000) for
# -Release bundled builds; debug builds load JS from Metro instead. Pass -ServerUrl https://<staging>
# once staging exists. Every build is signed with the EAS keystore (credentials.json).
# -SkipBuild only collects the APK already built for that build type.
param(
  [Parameter(Mandatory = $true)][ValidateSet('development', 'preview', 'production')][string]$Env,
  [switch]$Release,
  [switch]$AllArchs,
  [switch]$SkipBuild,
  [string]$ServerUrl
)
$ErrorActionPreference = 'Stop'
$mobile = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $mobile
$debugBuild = ($Env -eq 'development') -and -not $Release
$buildType = if ($debugBuild) { 'debug' } else { 'release' }
$apkSrc = Join-Path $mobile "android\app\build\outputs\apk\$buildType\app-$buildType.apk"

if (-not $SkipBuild) {
  # development has its own package id (see app.config.js); preview/production share one.
  $baseId = 'com.lumvyr.zakattracker'
  $wantId = switch ($Env) { 'development' { "$baseId.dev" } default { $baseId } }
  $gradleFile = Join-Path $mobile 'android\app\build.gradle'
  $needPrebuild = $true
  if (Test-Path $gradleFile) {
    $m = [regex]::Match((Get-Content $gradleFile -Raw), "applicationId\s+'([^']*)'")
    $needPrebuild = (-not $m.Success) -or ($m.Groups[1].Value -ne $wantId)
  }
  # preview/production bake in the production data-server address, so they need a fresh prebuild.
  if ($Env -eq 'preview' -or $Env -eq 'production') { $needPrebuild = $true }
  if ($Env -eq 'preview' -or $Env -eq 'production') {
    if (-not $ServerUrl) { $ServerUrl = $env:EXPO_PUBLIC_DATA_API_URL }
    if (-not $ServerUrl) {
      # Production data server on the NAS (Tailscale MagicDNS): stable across DHCP changes and reboots,
      # reachable from the phone on any network with Tailscale connected, http inside the WireGuard tunnel.
      $ServerUrl = 'http://nas-nazri-arch.tail17f198.ts.net:3000'
    }
    if ($ServerUrl -match '//(localhost|127\.|0\.0\.0\.0)') { throw "-ServerUrl must be a reachable address (the NAS Tailscale name or staging https URL), not localhost: $ServerUrl" }
    Write-Host "Data server address baked into this build: $ServerUrl (editable in the app's Backup screen)"
  }

  # Map repo root to a short drive to stay under Windows' 260-char path limit (native CMake build).
  # Prebuild AND gradle both run from it: autolinking records absolute paths, and mixing C:\ and M:\ breaks codegen.
  $drive = 'M:'
  if (Test-Path "$drive\") { throw "$drive is already in use; free it or edit `$drive in this script." }
  subst $drive $repo
  try {
    switch ($Env) {
      'development' {
        $env:APP_VARIANT = 'development'
        # Dev address (this PC) for -Release bundled builds; debug dev-client builds load JS from
        # Metro, whose own process env decides (plain `expo start` falls back to the same address).
        $env:EXPO_PUBLIC_DATA_API_URL = if ($ServerUrl) { $ServerUrl } else { 'http://rog.tail17f198.ts.net:3000' }
      }
      'preview' { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue; $env:EXPO_PUBLIC_DATA_API_URL = $ServerUrl }
      default { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue; $env:EXPO_PUBLIC_DATA_API_URL = $ServerUrl }
    }
    if ($needPrebuild) {
      Write-Host "Regenerating android/ for $Env (package id $wantId)..."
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
