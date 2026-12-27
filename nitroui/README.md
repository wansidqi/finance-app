# Zakat Tracker (Nitro) — Android APK builds

Two local Android builds, both pointing at the data server configured in `nitroui/.env` (this checkout is currently set to the local LAN server `http://192.168.100.106:3000`; production is `https://finance-server.sidqi.me`):

| `-Env`   | Package (applicationId)            | Build type | Signing | JS | Output |
| -------- | ---------------------------------- | ---------- | ------- | -- | ------ |
| `nitro`  | `com.lumvyr.zakattracker.nitro`     | **release** (preview) | EAS preview keystore (`android/signing.properties`) | bundled Hermes bytecode, runs standalone | `releases/nitro-preview/nitro-preview_v<version>.apk` |
| `dev`    | `com.lumvyr.zakattracker.nitro.dev` | **debug** (dev client) | `android/app/debug.keystore` | loaded from `bun run start` | `releases/nitro-dev/nitro-dev_v<version>.apk` |

The `.dev` suffix comes from `applicationIdSuffix` on the debug build type in
`android/app/build.gradle.kts`, so both APKs install side by side — the debug
one is labelled "Zakat Tracker (Nitro Dev)"
(`android/app/src/debug/res/values/strings.xml`). `bun run android` now installs
that `.dev` package too; `--release` targets the `.nitro` package.

> **Data server:** Nitro's bundler does not inline `EXPO_PUBLIC_*` (see the
> note in `src/local/data-source.ts`); `scripts/gen-env.mjs` bakes `DATA_API_URL`
> from `nitroui/.env` into `src/local/env.generated.ts`. With the local-dev
> `.env`, both dev sessions and local builds point at the local backend over the
> LAN IP (`http://<lan-ip>:3000`, local MySQL), without Tailscale. When
> `DATA_API_URL` is empty, `getServerUrl()` falls back to `PRODUCTION_SERVER_URL`
> (`https://finance-server.sidqi.me`).

---

## Connecting the dev client (Nearby / LAN IP / USB / tailnet)

The `dev` APK ships no JavaScript — it is a dev client that loads the bundle from
`bun run start` and remembers whichever server you pick in **Dev Servers**
(`shared_prefs/NitroUIDev.xml` → `lastServerURL`). `scripts/start.ts` now defaults
`NITRO_DEV_SERVER_URL` to this PC's LAN IPv4 (e.g. `http://192.168.x.x:8081`), so
same-Wi-Fi devices work without Tailscale; MagicDNS is only a fallback when no LAN
address is found. `nitroui/.env`'s `DATA_API_URL` similarly points at the local
backend's LAN IP (`http://<lan-ip>:3000`) for local testing. Ways to point it at
this machine, in order of convenience.

### Nearby (recommended — same Wi-Fi, no adb)

`bun run start` now also publishes the dev server over mDNS, so the phone lists it
under **Nearby** and one tap is enough. On macOS the NitroUI CLI already does this
(`dns-sd`); everywhere else `scripts/mdns-dev-advertiser.mjs` does it:

```powershell
bun run start          # bundler + advertiser in one process tree
```

Tap the row named after your machine (e.g. `huawei-laptop`) → the phone connects to
`http://<lan-ip>:8081`. That URL is saved, so later launches from the app icon skip
the list entirely.

Requirements:

- Phone and PC on the **same Wi-Fi/subnet**. mDNS does not cross subnets, VPN exit
  nodes, or the tailnet — this route never uses `*.ts.net` names.
- Router must not isolate clients (guest networks and some mesh APs block multicast).
- Windows: inbound **TCP 8081** for the bundler and **UDP 5353** for the advertiser,
  allowed on the **Private** profile. The firewall usually auto-creates a
  Public-only rule for `bun.exe`, which silently blocks the phone (symptom: the
  phone resolves the server, then times out after 8 s). Fix once, in an elevated
  PowerShell:

  ```powershell
  New-NetFirewallRule -DisplayName "NitroUI dev server 8081" -Direction Inbound -Protocol TCP -LocalPort 8081 -Action Allow -Profile Private
  New-NetFirewallRule -DisplayName "NitroUI mDNS 5353" -Direction Inbound -Protocol UDP -LocalPort 5353 -Action Allow -Profile Private
  ```

Run the advertiser on its own (e.g. against a bundler started elsewhere):

```powershell
bun run dev:advertise                                   # defaults: port 8081, this machine's name
bun run dev:advertise -- --port 8082 --verbose          # options: --instance, --address, --host
node scripts/mdns-dev-advertiser.mjs --query            # self-test: query the advertised records
```

### USB (adb reverse)

With the phone plugged in (or wireless adb on):

```powershell
adb reverse tcp:8081 tcp:8081
```

then tap **This computer** (`http://localhost:8081`) in **Dev Servers**. Note that
any launch through the CLI's `a`/`shift+a` re-remembers `localhost`, which breaks
the Nearby/tailnet URL until it is tapped again.

### Tailnet (works from any network — optional, not required)

Only needed when the phone is not on the same Wi-Fi as this PC. Needs Tailscale
connected on the phone. The launcher has no URL field, so inject the URL once —
it is remembered like a tapped server:

```powershell
adb shell am start -n com.lumvyr.zakattracker.nitro.dev/com.lumvyr.zakattracker.MainActivity --es NitroUIDevServerURL http://huawei-laptop.tail17f198.ts.net:8081
```

`bun run start` prefers the LAN IPv4 by default; when Tailscale is the only
route (no LAN interface), it falls back to this MagicDNS name (resolved per
machine via `tailscale status --json`; override with `NITRO_DEV_SERVER_URL`). After the
one-time injection, launch from the icon — never tap the USB row, which forgets it.

> **Data needs no Tailscale**, whichever route loads the JS: the API address is
> `https://finance-server.sidqi.me` (public HTTPS via Cloudflare), or the baked
> `DATA_API_URL` from `.env`. Tailscale above is only for loading dev-client JS
> from this PC.

---

## Prerequisites (before the first build)

Everything below is Windows-specific — the build script is PowerShell and the
Android native build runs locally. CI/Linux equivalents are not covered here.

### 1. Bun 1.2+

Bundler, CLI, and all `package.json` scripts run on bun.

```powershell
winget install Oven-sh.Bun
bun --version
```

### 2. JDK 17

Gradle 8.13 + AGP 8.13 need **JDK 17 or newer to run**, and the NitroUI Gradle
plugin pins the compile toolchain to **Java 17** (`kotlin.jvmToolchain(17)` in
`android/app` and `nitro-ui-runtime`). A newer JDK alone is not enough: Gradle
must be able to *find* a JDK 17 installation, otherwise the build stops with
`No matching toolchains found for requested specification: {languageVersion=17}`.

Easiest is to make JDK 17 the one Gradle runs with:

```powershell
winget install EclipseAdoptium.Temurin.17.JDK
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.x-hotspot"   # set permanently in System Properties
java -version   # must print 17.x
```

(The build script detects an installed JDK 17 and warns when it cannot find one.)

### 3. Android SDK

Android Studio (or the standalone command-line tools) with:

| Component | Version | Why |
| --------- | ------- | --- |
| `platforms;android-36` | 36 | `compileSdk` / `targetSdk` |
| `ndk;29.0.14206865` | 29.0.14206865 | NitroUI compiles its C++ runtime (`libNitroUIRuntime.so`) — the version is pinned by `ndkVersion` in `android/app/build.gradle.kts` |
| `cmake;3.22.1` | 3.22.1 | pinned by `nitro-ui-runtime`'s `externalNativeBuild` |
| `build-tools;36.0.0` | 36.0.0 | `apksigner` (signature verification) |
| `platform-tools` | any | `adb` install (optional) |

Install/re-check them (run from `cmd`/PowerShell, accept licences once). If the
variables below are not set yet, `$sdk` is the default SDK location:

```powershell
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" --licenses
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" `
  "platforms;android-36" "ndk;29.0.14206865" "cmake;3.22.1" "build-tools;36.0.0" "platform-tools"
```

Environment variables (set permanently in System Properties):

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path += ";$env:ANDROID_HOME\platform-tools"   # for adb
```

`ANDROID_HOME` may be omitted if the SDK is at the default
`%LOCALAPPDATA%\Android\Sdk` — the script checks both, then fails with the
`sdkmanager` command for anything missing.

### 4. JS dependencies installed

```powershell
cd nitroui
bun install        # postinstall runs `nitro-ui prepare`, which writes .nitro/
```

`.nitro/` is generated and gitignored — the Android Gradle project reads its
paths from `.nitro/android/paths.properties`, so the build fails without it.

### 5. Release signing (`-Env nitro` only)

`android/signing.properties` (gitignored) supplies the keystore for release:

```properties
storeFile=C:/path/to/keystore.jks      # forward slashes, absolute
storePassword=…
keyAlias=…
keyPassword=…
```

When the file is missing, `scripts/build-apk.ps1` generates it from the
`SIGNING_*` values in `.env` (see `.env.example` — build-time only, never
bundled), falling back to `android/signing/credentials.json` +
`android/signing/keystore.jks` (both gitignored; the EAS
preview/production keystore the Expo app used — SHA-1 `51:84:6B:…:65:1B`;
legacy `mobile/credentials.json` also still works), so a normal checkout
needs no manual step. Re-download those credentials with:

```powershell
cd mobile
npx eas-cli credentials -p android      # → "Download credentials from EAS"
```

Without the file (and without `android/signing/credentials.json`) the script refuses to
build the release. `-AllowDebugSigning` overrides this with the debug keystore —
only for throwaway APKs, since it can never be updated in place by the real key.

### 6. Google Sign-In (one-time console work per package)

Google Sign-In only works when Google Cloud Console (project `429470441903`,
the one behind the "Finance Web" web client `429470441903-0hli59j0…` that
`default_web_client_id` holds) has an **Android OAuth client for the exact
package id + signing SHA-1**:

| Build | Package | SHA-1 | Console client |
| ----- | ------- | ----- | -------------- |
| `-Env nitro` | `com.lumvyr.zakattracker.nitro` | `51:84:6B:…:65:1B` (EAS preview key) | Created 2026-12-14 |
| `-Env dev` | `com.lumvyr.zakattracker.nitro.dev` | debug keystore: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` | **Not created** — interactive sign-in on the dev client still fails |

Existing clients for other packages (`com.lumvyr.zakattracker`,
`com.lumvyr.zakattracker.dev`) do **not** cover these builds even when the
SHA-1 matches: the package name is part of the client's identity.

A missing/mismatched client usually does not surface as
`UnregisteredOnApiConsole`. Credential Manager reports it as a cancellation,
nitro-google-signin resolves `{ type: "cancelled" }`, and the sign-in card
shows **"Google sign-in was cancelled."** (`src/services/server-auth.ts`) even
though nobody cancelled. Confirm on a device with:

```powershell
adb logcat -s NitroGoogleSignIn
# Sign-in was cancelled. If it happens right after picking an account,
# check the SHA-1 fingerprints of the Android OAuth client.
```

Registering the client needs no rebuild — Google checks it server-side at
sign-in time. The script prints the SHA-1 of the APK it produced, which is the
value to register.

### 7. Misc

- **Network:** the first build downloads the Gradle 8.13 distribution plus the
  Maven and NDK/CMake dependencies (several GB of tooling and C++
  intermediates) — allow ~10 minutes. Incremental builds are much faster.
- **PowerShell 5.1+** (Windows 10/11 default is fine).
- **Network:** local dev uses the PC's LAN IP (no Tailscale needed when phone and
  PC share Wi-Fi); the standalone release APK reaches production over HTTPS.
- Keep the checkout path short (`C:\...\finance-app\nitroui` is fine). Windows'
  260-character limit can break the C++ (ninja/CMake) step when the project sits
  inside a deep directory.
- **SDK upgrades:** after updating any `nitro-ui-*` package, run
  `bun run nitro-ui upgrade --json` and apply the native-project changes it
  reports before building (details in `AGENTS.md`).

---

## Build

```powershell
cd nitroui

# Preview release APK (com.lumvyr.zakattracker.nitro), production API
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1 -Env nitro

# Debug/dev-client APK (com.lumvyr.zakattracker.nitro.dev), production API
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1 -Env dev
```

or the shortcuts (extra flags need the direct form above):

```powershell
bun run apk:nitro
bun run apk:dev
```

### Options

| Flag | Applies to | Meaning |
| ---- | ---------- | ------- |
| `-Env nitro\|dev` | both | Which APK to build (required). |
| `-Abi arm64-v8a\|x86_64` | both | Target ABI, default `arm64-v8a` (real phones). Use `x86_64` for an emulator — release builds are arm64-only, so this is a `dev`-only choice there. |
| `-AllArchs` | `dev` | Build both ABIs (larger APK/CMake build). Rejected for `nitro` (release is arm64-v8a by design). |
| `-SkipBuild` | both | Only collect/verify the last build output (from `.nitro/android/apks/<variant>.json`). |
| `-SkipTypecheck` | `nitro` | Skip the `bun run typecheck` gate the release build runs by default. |
| `-AllowDebugSigning` | `nitro` | Produce a debug-signed release when `android/signing.properties` is unavailable. |
| `-RepoRoot <path>` | both | Folder holding `releases/` and `mobile/`. Only needed for `subst` builds (next section), where the app folder is a drive root with no parent to infer. |

### Windows: build paths over 260 characters

The C++ step has to mirror each source path into its object directory. Windows
caps that at 260 characters (`ninja: error: Stat(...): Filename longer than 260
characters`), and this repo's real path plus Bun's **isolated** `node_modules`
layout (`.bun/<pkg>@<version>+<hash>/node_modules/…`, ~61 extra chars per
dependency) blows past it. `LongPathsEnabled` does not help — the limit is
inside ninja, not the OS. Workaround:

```powershell
cd nitroui
bun install --linker=hoisted              # drop the .bun/<pkg>@<ver>+<hash> segment
subst N: (Get-Location).Path              # N:\ must be THIS folder, not its parent
Remove-Item .nitro\android\cxx -Recurse -Force   # caches hold the old absolute paths

powershell -ExecutionPolicy Bypass -File N:\scripts\build-apk.ps1 `
  -Env nitro -RepoRoot <path to the folder containing mobile and releases>

subst N: /D
bun install                               # back to the isolated layout
```

Mounting the **parent** folder instead (`subst N: <repo root>`) is not enough:
it costs 8 extra characters per path and lands at 266+ — still over the limit.
With `N:\` as the app root the longest generated object path is ~250.

### Output and install

```
releases/nitro-preview/nitro-preview_v1.0.0.apk   # release preview
releases/nitro-dev/nitro-dev_v1.0.0.apk           # debug dev client
```

A repeat build of the same version becomes `…-2.apk`, `…-3.apk`, and so on
(`releases/` is gitignored). Install over USB/ADB:

```powershell
adb install -r "releases\nitro-preview\nitro-preview_v1.0.0.apk"
```

Both packages are independent: uninstalling one leaves the other's data alone.

> **Upgrading from the old single-package setup:** before this change every
> Nitro build (debug and release) was `com.lumvyr.zakattracker.nitro`. A
> debug-signed `.nitro` install from that era cannot be updated by the release
> APK (different key) — uninstall it first, then install
> `releases/nitro-preview/nitro-preview_v<version>.apk`. Debug builds now live at
> `.nitro.dev`, so the two can coexist afterwards.

### Version bump

Edit `versionCode` / `versionName` in `android/app/build.gradle.kts`; the APK
file name follows `versionName`.

---

## Using the `dev` build

The debug APK does **not** embed JS — it is a dev client:

```powershell
cd nitroui
bun run start        # Nitro dev server, default http://<lan-ip>:8081 (no Tailscale)
```

Launch the app from the launcher (or `a` in the dev terminal). It restores the
last dev-server URL; see `scripts/start.ts` and the notes in `MIGRATION_PLAN.md`
about LAN/Tailscale, `adb reverse`, and the patched CLI. While it runs, it talks
to the data server baked in `nitroui/.env` (`DATA_API_URL`, currently
`http://192.168.100.106:3000` backed by local MySQL).

The `nitro` release APK is standalone — no dev server needed.

---

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| `No matching toolchains found … {languageVersion=17}` | Install JDK 17 and make it visible to Gradle (`JAVA_HOME`, or `-Dorg.gradle.java.installations.paths=<jdk17>`). |
| `NDK at … did not have a source.properties file` / `NDK not configured` | Install exactly `ndk;29.0.14206865` (or update `ndkVersion` in `android/app/build.gradle.kts` to the installed one). |
| `CMake '3.22.1' was not found` | `sdkmanager "cmake;3.22.1"`. |
| `Run nitro-ui prepare to configure Android dependencies` | `bun install` in `nitroui` (or `bun run nitro-ui prepare`). |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | The installed app has the same package id but a different key. Uninstall `com.lumvyr.zakattracker.nitro[.dev]` first, or rebuild with the right keystore. |
| `UnregisteredOnApiConsole` / `DEVELOPER_ERROR` on Google sign-in | Register the package id + APK SHA-1 (printed at the end of the build) as an Android OAuth client. |
| **"Google sign-in was cancelled."** right after tapping the button (nobody cancelled) | Same OAuth mismatch reported as a cancellation, not `DEVELOPER_ERROR` — check `adb logcat -s NitroGoogleSignIn`, then register the package + SHA-1 (Prerequisites §6). |
| ninja/CMake fails with long path errors | Move the checkout to a shorter path (e.g. `C:\nui`) and re-run `bun install`. |
| Release aborts with "Missing release signing config" | Add `android/signing.properties` (see above) or pass `-AllowDebugSigning`. |
