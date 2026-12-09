# Local APK build, collected as <repo root>/releases/<env>/<env>_v<version>.apk
#   powershell -File mobile/scripts/build-apk.ps1 -Env development|preview|server|production [-Release] [-AllArchs] [-SkipBuild] [-ServerUrl http://<ip>:3000]
# -Env development builds a DEBUG (dev-client) APK that loads JS from Metro; pass -Release for a bundled release build.
# preview/server/production are always release builds. -Env server is a preview-style build with its own package
# (com.lumvyr.zakattracker.server) pointed at the data server: -ServerUrl, else EXPO_PUBLIC_DATA_API_URL, else
# http://<this computer's LAN IP>:3000. Always an IP address: a phone cannot reach this computer as localhost. Every build is signed with the EAS keystore (credentials.json).
# -SkipBuild only collects the APK already built for that build type.
param(
  [Parameter(Mandatory = $true)][ValidateSet('development', 'preview', 'server', 'production')][string]$Env,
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
  # development and server each have their own package id (see app.config.js); preview/production share one.
  $baseId = 'com.lumvyr.zakattracker'
  $wantId = switch ($Env) { 'development' { "$baseId.dev" } 'server' { "$baseId.server" } default { $baseId } }
  $gradleFile = Join-Path $mobile 'android\app\build.gradle'
  $needPrebuild = $true
  if (Test-Path $gradleFile) {
    $m = [regex]::Match((Get-Content $gradleFile -Raw), "applicationId\s+'([^']*)'")
    $needPrebuild = (-not $m.Success) -or ($m.Groups[1].Value -ne $wantId)
  }
  # preview also carries the data-source switch (DATA_SERVER=1), so it needs the same address and a fresh prebuild.
  if ($Env -eq 'preview') { $needPrebuild = $true }
  if ($Env -eq 'server' -or $Env -eq 'preview') {
    if (-not $ServerUrl) { $ServerUrl = $env:EXPO_PUBLIC_DATA_API_URL }
    if (-not $ServerUrl) {
      # The adapter that has a default gateway is the one on the Wi-Fi/LAN the phone will share.
      $ip = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.IPv4Address } |
        ForEach-Object { $_.IPv4Address[0].IPAddress } | Select-Object -First 1
      if (-not $ip) { throw "Could not detect this computer's LAN IP; pass -ServerUrl http://<ip>:3000" }
      $ServerUrl = "http://$($ip):3000"
    }
    if ($ServerUrl -match '//(localhost|127\.|0\.0\.0\.0)') { throw "-ServerUrl must be this computer's IP address, not localhost: $ServerUrl" }
    Write-Host "Data server address baked into this build: $ServerUrl (editable in the app's Backup screen)"
  }

  # Map repo root to a short drive to stay under Windows' 260-char path limit (native CMake build).
  # Prebuild AND gradle both run from it: autolinking records absolute paths, and mixing C:\ and M:\ breaks codegen.
  $drive = 'M:'
  if (Test-Path "$drive\") { throw "$drive is already in use; free it or edit `$drive in this script." }
  subst $drive $repo
  try {
    switch ($Env) {
      'development' { $env:APP_VARIANT = 'development' }
      'server' { $env:APP_VARIANT = 'server'; $env:EXPO_PUBLIC_DATA_API_URL = $ServerUrl }
      'preview' { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue; $env:DATA_SERVER = '1'; $env:EXPO_PUBLIC_DATA_API_URL = $ServerUrl }
      default { Remove-Item Env:APP_VARIANT -ErrorAction SilentlyContinue; Remove-Item Env:DATA_SERVER -ErrorAction SilentlyContinue }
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
