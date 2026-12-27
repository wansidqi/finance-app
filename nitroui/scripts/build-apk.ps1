# Local APK build for the Nitro app, collected as
#   <repo root>/releases/nitro-preview/nitro-preview_v<version>.apk  (-Env nitro)
#   <repo root>/releases/nitro-dev/nitro-dev_v<version>.apk          (-Env dev)
#
#   powershell -ExecutionPolicy Bypass -File nitroui/scripts/build-apk.ps1 -Env nitro [-SkipBuild] [-SkipTypecheck] [-AllowDebugSigning]
#   powershell -ExecutionPolicy Bypass -File nitroui/scripts/build-apk.ps1 -Env dev   [-Abi arm64-v8a|x86_64] [-AllArchs] [-SkipBuild]
#
# -RepoRoot <path>  Where releases/ and mobile/ live. Defaults to the parent of
#                   this app folder. Required when the script is run from a
#                   subst drive (Windows MAX_PATH workaround, see README.md):
#                   there $app IS a drive root, so it has no parent to infer.
#
# -Env nitro  PREVIEW RELEASE APK - package com.lumvyr.zakattracker.nitro.
#             Gradle release variant (minified, arm64 by default), JS bundled
#             and compiled to Hermes bytecode at build time, so it runs
#             standalone. Signed with android/signing.properties - the EAS
#             preview keystore, auto-generated below from
#             android/signing/credentials.json (fallback: the legacy
#             mobile/credentials.json) when the file is missing
#             (SHA-1 51:84:6B:...:65:1B). Refuses to
#             collect a debug-signed release unless -AllowDebugSigning is passed,
#             because a debug-signed APK can never be updated in place later.
# -Env dev    DEBUG / dev-client APK - package com.lumvyr.zakattracker.nitro.dev
#             (applicationIdSuffix in android/app/build.gradle.kts), so it
#             installs next to the release build. Signed with the committed
#             android/app/debug.keystore. It loads JS from `bun run start`
#             (Metro-equivalent Nitro dev server) instead of embedding a bundle:
#             start the server before launching the app, and expect the first
#             launch after an install to need the dev server reachable.
#
# Both variants talk to the PRODUCTION data server by default. The Nitro
# bundler does not inline env vars (verified - see src/local/data-source.ts);
# a DATA_API_URL in .env is baked in by gen-env (Build section below),
# otherwise getServerUrl() falls back to PRODUCTION_SERVER_URL
# (finance-server.sidqi.me over HTTPS via Cloudflare). The script prints that address and warns if
# getServerUrl() no longer falls back to it.
#
# Prerequisites are listed in nitroui/README.md; the checks below fail with the
# exact fix rather than a Gradle stack trace wherever possible.
param(
  [Parameter(Mandatory = $true)][ValidateSet('nitro', 'dev')][string]$Env,
  [ValidateSet('arm64-v8a', 'x86_64')][string]$Abi = 'arm64-v8a',
  [switch]$AllArchs,
  [switch]$SkipBuild,
  [switch]$SkipTypecheck,
  [switch]$AllowDebugSigning,
  [string]$RepoRoot
)
$ErrorActionPreference = 'Stop'

$app = Split-Path -Parent $PSScriptRoot
# $repo locates releases/ (and the legacy mobile/credentials.json fallback). A subst build (the
# Windows MAX_PATH workaround) mounts this app folder as a drive root, so $app
# has no parent to infer from - require -RepoRoot there instead of guessing.
if ($RepoRoot) {
  $repo = (Resolve-Path $RepoRoot).Path
} elseif ($app -match '^[A-Za-z]:\\?$') {
  throw "Cannot infer the repo root: the app folder is a drive root ($app), which happens when building from a subst drive. Pass -RepoRoot <path to the folder containing 'mobile' and 'releases'>."
} else {
  $repo = Split-Path -Parent $app
}
$android = Join-Path $app 'android'
$appGradle = Join-Path $android 'app\build.gradle.kts'
$gradleText = Get-Content $appGradle -Raw

$isRelease = ($Env -eq 'nitro')
$variant = if ($isRelease) { 'release' } else { 'debug' }
$packageId = if ($isRelease) { 'com.lumvyr.zakattracker.nitro' } else { 'com.lumvyr.zakattracker.nitro.dev' }
$outEnv = if ($isRelease) { 'nitro-preview' } else { 'nitro-dev' }
$apkName = if ($isRelease) { 'release APK' } else { 'debug APK (dev client)' }

# Keystore SHA-1 of the EAS preview/production key (env.md in this folder). Only a
# warning: a deliberately rotated upload key would trip it.
$expectedSha1 = 'E7:63:D4:A1:33:66:20:4A:31:5B:A2:86:73:E7:71:3A:4A:5D:42:9B'

function Fail([string]$message) {
  throw $message
}

# Runs a native command and returns its combined output. PowerShell 5.1 turns
# native stderr into a terminating error under $ErrorActionPreference = 'Stop',
# so switch it off for the call (java -version, apksigner and friends all write
# progress/warnings there).
function Invoke-Capture([string]$file, [string[]]$arguments) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { return (& $file @arguments 2>&1 | Out-String) } finally { $ErrorActionPreference = $previous }
}

# Runs a native command, streaming its output, and returns its exit code.
function Invoke-Native([string]$file, [string[]]$arguments) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $code = 0
  try {
    # Write-Host keeps the command's output out of this function's return value.
    # Left in the pipeline, every line would be collected at the call site, so
    # `$code = Invoke-Native ...` would be an array and `$code -ne 0` would be
    # truthy even for a successful build (that could never be detected before).
    & $file @arguments | ForEach-Object { Write-Host $_ }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  return $code
}

function Get-JdkMajor([string]$jdkDirectory) {
  $java = Join-Path $jdkDirectory 'bin\java.exe'
  if (-not (Test-Path $java)) { return $null }
  $output = Invoke-Capture $java @('-version')
  $match = [regex]::Match($output, 'version "(\d+)')
  if ($match.Success) { return [int]$match.Groups[1].Value }
  return $null
}

# The release build type pins the ABI list to arm64-v8a (real devices) in
# android/app/build.gradle.kts; x86_64 is debug-only for the emulator.
if ($isRelease -and $AllArchs) {
  Fail '-AllArchs is not available for -Env nitro: release APKs are arm64-v8a only (see the release build type in android/app/build.gradle.kts). Use -Env dev -Abi x86_64 for emulator builds.'
}
if ($isRelease -and $Abi -ne 'arm64-v8a') {
  Fail "-Abi $Abi is not available for -Env nitro: the release build type is arm64-v8a only. Use -Env dev -Abi $Abi for an emulator build."
}

Write-Host "=== Zakat Tracker (Nitro) - $apkName ==="
Write-Host "Package:   $packageId"
Write-Host "App dir:   $app"

# --- Prerequisites: bun + installed JS dependencies ---------------------------
$bun = Get-Command bun -ErrorAction SilentlyContinue
if (-not $bun) {
  Fail 'bun is not on PATH. Install it from https://bun.sh - this app builds with bun (bundler, CLI, PostCSS).'
}
$bunExe = $bun.Source
Write-Host "bun:       $(& $bunExe --version)"

if (-not (Test-Path (Join-Path $app 'node_modules'))) {
  Fail "node_modules is missing. Run: cd `"$app`"; bun install  (its postinstall runs 'nitro-ui prepare')."
}

# --- Prerequisites: JDK 17 ----------------------------------------------------
# The NitroUI Gradle plugin applies kotlin.jvmToolchain(17) and the runtime
# compiles Java 17, so Gradle needs a real JDK 17 toolchain - a newer JDK that
# only runs Gradle is not enough.
$javaHome = $env:JAVA_HOME
if (-not $javaHome -or -not (Test-Path (Join-Path $javaHome 'bin\java.exe'))) {
  $javaCommand = Get-Command java -ErrorAction SilentlyContinue
  if (-not $javaCommand) {
    Fail 'No JDK found. Install JDK 17 (Temurin) and point JAVA_HOME at it - the build requests a Java 17 toolchain.'
  }
  $javaHome = Split-Path -Parent (Split-Path -Parent $javaCommand.Source)
}
$javaMajor = Get-JdkMajor $javaHome
if ($null -eq $javaMajor) {
  Fail "Could not read the Java version from $javaHome. Install JDK 17 (Temurin) and set JAVA_HOME."
}
# Export the resolved JDK for Gradle too: when JAVA_HOME is unset or points at a
# missing directory, Gradle's wrapper refuses even after the fallback above worked.
$env:JAVA_HOME = $javaHome
if ($javaMajor -lt 17) {
  Fail "JAVA_HOME is JDK $javaMajor; Gradle 8 / AGP 8 need JDK 17 or newer to run. Install JDK 17 (Temurin) and set JAVA_HOME."
}

$hasJdk17 = ($javaMajor -eq 17)
if (-not $hasJdk17) {
  $roots = @(
    'C:\Program Files\Java',
    'C:\Program Files\Eclipse Adoptium',
    'C:\Program Files\Microsoft',
    (Join-Path $env:LOCALAPPDATA 'Programs\Eclipse Adoptium'),
    'C:\Program Files\Android\Android Studio\jbr'
  )
  foreach ($root in $roots) {
    if ($hasJdk17) { break }
    if (-not (Test-Path $root)) { continue }
    $candidates = if ((Split-Path -Leaf $root) -eq 'jbr') {
      @($root)
    } else {
      Get-ChildItem $root -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    }
    foreach ($candidate in $candidates) {
      if ((Get-JdkMajor $candidate) -eq 17) { $hasJdk17 = $true; break }
    }
  }
}
if ($hasJdk17) {
  Write-Host "jdk 17:    found (Gradle JAVA_HOME is $javaMajor)"
} else {
  Write-Warning "No JDK 17 found (JAVA_HOME is JDK $javaMajor). The build requests a Java 17 toolchain and will fail with 'No matching toolchains found'. Install Temurin 17 and either set JAVA_HOME to it or add -Dorg.gradle.java.installations.paths=<jdk17> in android/gradle.properties."
}

# --- Prerequisites: Android SDK components ------------------------------------
$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path $sdk)) {
  Fail "Android SDK not found (ANDROID_HOME, ANDROID_SDK_ROOT and $sdk are all missing). Install Android Studio or cmdline-tools and set ANDROID_HOME."
}
Write-Host "sdk:       $sdk"

$compileSdk = [regex]::Match($gradleText, 'compileSdk\s*=\s*(\d+)').Groups[1].Value
$ndkVersion = [regex]::Match($gradleText, 'ndkVersion\s*=\s*"([^"]+)"').Groups[1].Value
$missingSdk = @()
if (-not $compileSdk) { $missingSdk += 'platforms;android-36' }
elseif (-not (Test-Path (Join-Path $sdk "platforms\android-$compileSdk"))) { $missingSdk += "platforms;android-$compileSdk" }
if ($ndkVersion -and -not (Test-Path (Join-Path $sdk "ndk\$ndkVersion"))) { $missingSdk += "ndk;$ndkVersion" }
# nitro-ui-runtime pins CMake 3.22.1 (android/build.gradle.kts -> externalNativeBuild).
if (-not (Test-Path (Join-Path $sdk 'cmake\3.22.1'))) { $missingSdk += 'cmake;3.22.1' }
if ($missingSdk.Count -gt 0) {
  $sdkmanagerArgs = ($missingSdk | ForEach-Object { "`"$_`"" }) -join ' '
  Fail @"
Android SDK is missing: $($missingSdk -join ', ').
Install them in Android Studio > SDK Manager (SDK Platforms + SDK Tools > NDK + CMake),
or with sdkmanager (accept the licences once with `sdkmanager --licenses`):
  sdkmanager $sdkmanagerArgs
"@
}
Write-Host "android:   platform $compileSdk, NDK $ndkVersion, CMake 3.22.1"

# --- Release signing (nitro only) --------------------------------------------
$signingProps = Join-Path $android 'signing.properties'
if ($isRelease -and -not $SkipBuild) {
  if ($AllowDebugSigning) {
    Write-Warning '-AllowDebugSigning: the release APK will be signed with the DEBUG keystore and can never be updated in place by the real preview key.'
  } elseif (-not (Test-Path $signingProps)) {
    # android/signing.properties is gitignored; generate it from .env
    # SIGNING_* (build-time only, never bundled) when present, else from
    # the credentials file in android/signing/ (legacy fallback:
    # mobile/credentials.json), so a fresh clone can produce an
    # installable-over-preview release build without manual steps.
    $envFile = Join-Path $app '.env'
    $envVals = @{}
    if (Test-Path $envFile) {
      foreach ($line in Get-Content $envFile) {
        $t = $line.Trim()
        if ($t -eq '' -or $t.StartsWith('#')) { continue }
        $eq = $t.IndexOf('=')
        if ($eq -gt 0) {
          $v = $t.Substring($eq + 1).Trim()
          if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) { $v = $v.Substring(1, $v.Length - 2) }
          $envVals[$t.Substring(0, $eq).Trim()] = $v
        }
      }
    }
    $envStore = $envVals['SIGNING_STORE_FILE']
    if ($envStore -and $envVals['SIGNING_STORE_PASSWORD'] -and $envVals['SIGNING_KEY_ALIAS'] -and $envVals['SIGNING_KEY_PASSWORD']) {
      if (-not [System.IO.Path]::IsPathRooted($envStore)) { $envStore = Join-Path $app $envStore }
      if (-not (Test-Path $envStore)) {
        Fail "SIGNING_STORE_FILE in .env points at $envStore, which does not exist."
      }
      $keystoreAbsolute = (Resolve-Path $envStore).Path.Replace('\', '/')
      $propertyLines = @(
        '# Generated by nitroui/scripts/build-apk.ps1 from .env (SIGNING_*).',
        '# Gitignored. Delete to regenerate; edit by hand to use a different key.',
        "storeFile=$keystoreAbsolute",
        "storePassword=$($envVals['SIGNING_STORE_PASSWORD'])",
        "keyAlias=$($envVals['SIGNING_KEY_ALIAS'])",
        "keyPassword=$($envVals['SIGNING_KEY_PASSWORD'])"
      )
      Set-Content -Path $signingProps -Value $propertyLines -Encoding ascii
      Write-Host "signing:   generated $signingProps from .env (SIGNING_*)"
    }
    if (-not (Test-Path $signingProps)) {
    $localCredFile = Join-Path $android 'signing\credentials.json'
    $credFile = if (Test-Path $localCredFile) { $localCredFile } else { Join-Path $repo 'mobile\credentials.json' }
    if (-not (Test-Path $credFile)) {
      Fail @"
Missing release signing config: $signingProps
Create it (gitignored) with:
  storeFile=C:/path/to/eas-preview-keystore.jks   # forward slashes
  storePassword=<keystore password>
  keyAlias=<key alias>
  keyPassword=<key password>
or place credentials.json + keystore.jks in android/signing/, set
SIGNING_* in .env, or pass -AllowDebugSigning to build a throwaway
debug-signed release.
"@
    }
    $credential = Get-Content $credFile -Raw | ConvertFrom-Json
    $keystore = $credential.android.keystore
    $keystorePath = [string]$keystore.keystorePath
    if (-not [System.IO.Path]::IsPathRooted($keystorePath)) {
      # Relative to the credentials file's folder's parent in the legacy
      # mobile/ layout (mobile/credentials.json); in android/signing/ the
      # keystore sits beside credentials.json as keystore.jks.
      $credDir = Split-Path -Parent $credFile
      $candidates = @(
        (Join-Path $credDir $keystorePath),
        (Join-Path $credDir 'keystore.jks'),
        (Join-Path (Split-Path -Parent $credDir) $keystorePath)
      )
      $resolved = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
      $keystorePath = if ($resolved) { $resolved } else { $candidates[0] }
    }
    if (-not (Test-Path $keystorePath)) {
      Fail "$credFile points at $keystorePath, which does not exist. Re-download it with 'npx eas-cli credentials -p android' (into android/signing/) or create $signingProps by hand."
    }
    $keystoreAbsolute = (Resolve-Path $keystorePath).Path.Replace('\', '/')
    $propertyLines = @(
      "# Generated by nitroui/scripts/build-apk.ps1 from $credFile.",
      '# Gitignored. Delete to regenerate; edit by hand to use a different key.',
      "storeFile=$keystoreAbsolute",
      "storePassword=$($keystore.keystorePassword)",
      "keyAlias=$($keystore.keyAlias)",
      "keyPassword=$($keystore.keyPassword)"
    )
    Set-Content -Path $signingProps -Value $propertyLines -Encoding ascii
    Write-Host "signing:   generated $signingProps from $credFile"
    }
  }

  if (Test-Path $signingProps) {
    $storeLine = Get-Content $signingProps | Where-Object { $_ -match '^\s*storeFile\s*=' } | Select-Object -First 1
    if (-not $storeLine) { Fail "$signingProps has no storeFile entry." }
    $storeFile = ($storeLine -split '=', 2)[1].Trim()
    if (-not [System.IO.Path]::IsPathRooted($storeFile)) {
      $storeFile = Join-Path (Join-Path $android 'app') $storeFile
    }
    if (-not (Test-Path $storeFile)) {
      Fail "android/signing.properties storeFile does not exist: $storeFile"
    }
    Write-Host "signing:   $storeFile"
  }
}

# --- Version (also the APK file name) ----------------------------------------
$version = [regex]::Match($gradleText, 'versionName\s*=\s*"([^"]+)"').Groups[1].Value
if (-not $version) { Fail "Could not read versionName from $appGradle" }
$versionCode = [regex]::Match($gradleText, 'versionCode\s*=\s*(\d+)').Groups[1].Value
if ($versionCode) { Write-Host "version:   $version (versionCode $versionCode)" } else { Write-Host "version:   $version" }

# --- Build --------------------------------------------------------------------
if (-not $SkipBuild) {
  # Bake .env (plain-name config) into src/local/env.generated.ts so the
  # bundle carries it — the bundler itself does not inline env vars.
  # Release mode: DEV_RESET_SECRET is never emitted into release bundles.
  # Preview/release builds always talk to production, regardless of the local
  # dev DATA_API_URL in .env (debug builds keep using .env).
  if ($isRelease) {
    $prodSource = Join-Path $app 'src\local\data-source.ts'
    $prodUrl = [regex]::Match((Get-Content $prodSource -Raw), 'PRODUCTION_SERVER_URL\s*=\s*"([^"]+)"').Groups[1].Value
    if (-not $prodUrl) { Fail 'Could not read PRODUCTION_SERVER_URL from src/local/data-source.ts.' }
    $env:DATA_API_URL = $prodUrl
    Write-Host "Forcing preview data server: $prodUrl"
  } else {
    Remove-Item Env:DATA_API_URL -ErrorAction SilentlyContinue
  }
  Write-Host 'Generating env module from .env...'
  Push-Location $app
  try { $code = Invoke-Native $bunExe @('scripts/gen-env.mjs') } finally { Pop-Location }
  if ($code -ne 0) { Fail 'gen-env failed - see output above.' }

  if ($isRelease -and -not $SkipTypecheck) {
    Write-Host 'Typechecking...'
    Push-Location $app
    try { $code = Invoke-Native $bunExe @('run', 'typecheck') } finally { Pop-Location }
    if ($code -ne 0) { Fail 'typecheck failed - fix it, or pass -SkipTypecheck.' }
  }

  $cliArgs = @('run', 'android', '--build-only')
  if ($isRelease) { $cliArgs += '--release' }
  if (-not $AllArchs) { $cliArgs += @('--abi', $Abi) }
  $abiText = if ($AllArchs) { 'all ABIs (arm64-v8a, x86_64)' } else { $Abi }

  Write-Host "Building $Env ($variant) for $abiText..."
  Write-Host "  bun $($cliArgs -join ' ')"
  Push-Location $app
  try { $code = Invoke-Native $bunExe $cliArgs } finally { Pop-Location }
  if ($code -ne 0) { Fail "Android build failed ($code)." }
}

# --- Locate the APK via the NitroUI Gradle plugin's metadata ------------------
# The CLI writes .nitro/android/apks/<variant>.json (record<Variant>NitroUIApk),
# so build output paths stay correct across SDK upgrades.
$metadataPath = Join-Path $app ".nitro\android\apks\$variant.json"
if (-not (Test-Path $metadataPath)) {
  Fail "No $variant build metadata at $metadataPath. Run the script without -SkipBuild first."
}
$metadata = Get-Content $metadataPath -Raw | ConvertFrom-Json
if ($metadata.applicationId) { $packageId = $metadata.applicationId }   # authoritative
$elements = @($metadata.elements)
$chosen = $null
foreach ($element in $elements) {
  $abiFilters = @($element.filters) | Where-Object { $_.type -eq 'ABI' }
  if ($AllArchs -or -not $abiFilters -or ($abiFilters | Where-Object { $_.identifier -eq $Abi })) {
    $chosen = $element
    break
  }
}
if (-not $chosen) {
  Fail "The $variant build has no APK for ABI $Abi (elements: $($elements.Count)). Re-run without -SkipBuild, or pass -AllArchs."
}
$apk = $chosen.outputFile
if (-not (Test-Path $apk)) { Fail "Metadata points at a missing APK: $apk" }

# --- Collect ------------------------------------------------------------------
# Layout matches mobile/scripts/build-apk.ps1: releases/<channel>/<channel>_v<version>.apk,
# with -2, -3, ... for repeat builds of the same version. The channel is the build
# type, not the -Env selector: -Env nitro -> nitro-preview, -Env dev -> nitro-dev.
$outDir = Join-Path $repo "releases\$outEnv"
New-Item -ItemType Directory -Force $outDir | Out-Null
$dest = Join-Path $outDir "${outEnv}_v$version.apk"
$n = 2
while (Test-Path $dest) {
  $dest = Join-Path $outDir "${outEnv}_v$version-$n.apk"
  $n++
}
Copy-Item $apk $dest

# --- Report -------------------------------------------------------------------
$dataSource = Join-Path $app 'src\local\data-source.ts'
$dataSourceText = Get-Content $dataSource -Raw
$server = [regex]::Match($dataSourceText, 'PRODUCTION_SERVER_URL\s*=\s*"([^"]+)"').Groups[1].Value
$envGenerated = Join-Path $app 'src\local\env.generated.ts'
$bakedServer = ''
if (Test-Path $envGenerated) {
  $bakedServer = [regex]::Match((Get-Content $envGenerated -Raw), 'DATA_API_URL\s*=\s*"([^"]*)"').Groups[1].Value
}
$effectiveServer = if ($bakedServer) { $bakedServer } else { $server }
$serverSource = if ($bakedServer) { 'DATA_API_URL from .env' } else { 'PRODUCTION_SERVER_URL' }
# The dev server URL lives in scripts/start.ts, not in data-source.ts:
# DEFAULT_SERVER_URL there is the *data* server (same host, port 3000), so
# appending a bundler port to it produced http://host:3000:8081.
$startScript = Join-Path $app 'scripts\start.ts'
$devServer = ''
if (Test-Path $startScript) {
  $devServer = [regex]::Match((Get-Content $startScript -Raw), "NITRO_DEV_SERVER_URL\s*\?\?=\s*[^\r\n]*?:\s*'([^']+)'").Groups[1].Value
}

Write-Host ''
Write-Host "APK:          $dest"
Write-Host "Package:      $packageId"
Write-Host "Variant:      $variant"
if ($effectiveServer) {
  Write-Host "Data server:  $effectiveServer ($serverSource)"
} else {
  Write-Warning 'Could not read DATA_API_URL / PRODUCTION_SERVER_URL - verify which server this build talks to.'
}
$getServerUrlBody = [regex]::Match($dataSourceText, 'export async function getServerUrl[\s\S]*?\n}').Value
if (-not $bakedServer -and $getServerUrlBody -and $getServerUrlBody -notmatch 'PRODUCTION_SERVER_URL') {
  Write-Warning 'getServerUrl() no longer falls back to PRODUCTION_SERVER_URL - this build may not use the production API. Check src/local/data-source.ts.'
}

# --- Signature verification (non-fatal) --------------------------------------
$apksigner = Get-ChildItem (Join-Path $sdk 'build-tools') -Recurse -Filter apksigner.bat -ErrorAction SilentlyContinue |
  Sort-Object FullName | Select-Object -Last 1
if ($apksigner) {
  $certs = Invoke-Capture $apksigner.FullName @('verify', '--print-certs', $dest)
  $sha1 = [regex]::Match($certs, 'SHA-1 digest:\s*([0-9A-Fa-f:]+)').Groups[1].Value.ToUpperInvariant()
  if ($sha1) {
    Write-Host "Signed SHA-1: $sha1"
    # apksigner prints digests without separators, while the expected value above
    # is copied from keytool/Play Console with colons - compare normalised, or a
    # correctly signed APK always looks wrong.
    if ($isRelease -and -not $AllowDebugSigning -and ($sha1 -replace ':', '') -ne ($expectedSha1 -replace ':', '')) {
      Write-Warning "Release signature differs from the EAS preview key ($expectedSha1). Installs over an existing preview build will fail with INSTALL_FAILED_UPDATE_INCOMPATIBLE."
    }
  }
} else {
  Write-Warning "apksigner not found under $sdk\build-tools - skipped signature check."
}

$adb = Get-Command adb -ErrorAction SilentlyContinue
if ($adb) {
  Write-Host "Install:      adb install -r `"$dest`""
}
if (-not $isRelease) {
  Write-Host ''
  Write-Host "Dev client:   this APK loads JS from the dev server - run 'bun run start' in nitroui before launching."
  if ($devServer) {
    Write-Host "              dev server default: $devServer (see scripts/start.ts)"
  }
}
Write-Host ''
if ($effectiveServer -and $effectiveServer -match '^https://finance-server\.sidqi\.me/?$') {
  Write-Host 'This build talks to PRODUCTION data. Be careful with edits while testing.'
} elseif ($effectiveServer) {
  Write-Host "This build talks to $effectiveServer. Be careful with edits while testing."
} else {
  Write-Host 'Verify which data server this build talks to before testing.'
}
