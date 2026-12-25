# Environment / Credentials Reference

Not committed logic, just a reference sheet for the Android package names,
signing keystores, and Google Cloud OAuth setup used across build profiles.
Keep this updated whenever credentials change — it's the fastest way to
avoid signature-mismatch install failures.

> Moved from `mobile/env.md` on 2026-12-15, when the signing credentials
> moved to `nitroui/android/signing/` (`credentials.json` + `keystore.jks`,
> gitignored) and `scripts/build-apk.ps1` learned to read them there
> (legacy `mobile/credentials.json` remains as a fallback). Most sections
> below describe the Expo/EAS era and are kept as history; the NitroUI
> additions are:
>
> - Package `com.lumvyr.zakattracker.nitro` (release, `-Env nitro`) is
>   signed with a locally generated NitroUI preview keystore
>   (`android/signing/keystore.jks`, gitignored; generated 2026-12-19) —
>   cert SHA-1 `E7:63:D4:A1:33:66:20:4A:31:5B:A2:86:73:E7:71:3A:4A:5D:42:9B`.
>   (The earlier EAS preview keystore `51:84:6B:…:65:1B` is no longer
>   present on this machine; installs signed with it cannot be updated in
>   place by this key — uninstall first.)
> - Google Cloud Android OAuth client for `…zakattracker.nitro` +
>   `E7:63:D4:A1:33:66:20:4A:31:5B:A2:86:73:E7:71:3A:4A:5D:42:9B`:
>   **needs to be created/updated** (2026-12-19). The earlier client was for
>   the old EAS SHA-1 `51:84:6B:…:65:1B` (created 2026-12-14).
> - `-Env dev` (`…zakattracker.nitro.dev`) uses the debug keystore
>   (`5E:8F:…:F6:25`); its OAuth client is still not created.
> - Plain-name config lives in `nitroui/.env` (gitignored; see
>   `.env.example`): `scripts/gen-env.mjs` bakes `GOOGLE_WEB_CLIENT_ID` /
>   `DATA_API_URL` into `src/local/env.generated.ts` for builds and the
>   dev server (the bundler does not inline env vars itself), and
>   `DEV_RESET_SECRET` into dev bundles only. Bundled values are public
>   config — never put real secrets there. The `SIGNING_*` keys in the
>   same file are build-time only: `scripts/build-apk.ps1` reads them to
>   generate `android/signing.properties` and the generator never emits
>   them into the bundle. (Expo-era sections below keep their historical
>   `EXPO_PUBLIC_` spellings — those were mobile/EAS variable names.)

## Summary — per environment

Development can be built two different ways — **EAS cloud**
(`eas build --profile development`) or **locally** (`expo run:android`, or
`eas build --local`, when EAS's free-tier build limit is hit) — and each
signs with a completely different keystore, so each has its own SHA-1 that
must be registered separately in Google Cloud Console. Switching between
them is exactly when `UnregisteredOnApiConsole` shows up: whichever SHA-1
isn't registered for the currently-installed build fails Google Sign-In.

| Environment          | Build profiles          | Package (applicationId)       | Build method               | Keystore                                                           | SHA-1                                                         |
| -------------------- | ----------------------- | ----------------------------- | -------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------- |
| Development          | `development`           | `com.lumvyr.zakattracker.dev` | EAS cloud                  | Auto-generated in the cloud on 2026-08-28                          | `59:08:5C:AD:38:82:8B:AF:38:D0:30:F1:CA:AA:57:F7:34:A5:8B:87` |
| Development          | `development`           | `com.lumvyr.zakattracker.dev` | Local (`expo run:android`) | `android/app/debug.keystore` (gitignored, alias `androiddebugkey`) | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` |
| Preview / Production | `preview`, `production` | `com.lumvyr.zakattracker`     | EAS cloud                  | `RSRh8UH4-J`                                                       | `51:84:6B:9B:9B:15:7A:CC:AF:4E:62:41:08:CF:C2:E3:CD:F4:65:1B` |

**Local debug SHA-1 status: not yet registered in Google Cloud Console.**
Add it as a second Android OAuth client for `com.lumvyr.zakattracker.dev`
(alongside the existing EAS one) to make Google Sign-In / Drive backup work
on locally-built installs too. Extracted with:

```
keytool -list -v -keystore android/app/debug.keystore -alias androiddebugkey -storepass android -keypass android
```

This SHA-1 is static across ordinary local rebuilds — Android's tooling
only generates `debug.keystore` if it doesn't already exist at that path,
and the whole `android/` folder is gitignored (never committed). It **will
change** if that file is ever deleted or regenerated: `npx expo prebuild
--clean`, deleting `android/`, or building fresh on a different machine all
mint a new debug key with a new SHA-1.

Development's EAS SHA-1 was extracted by downloading the keystore
(`eas credentials -p android` → `development` → Keystore → "Download
existing keystore", saved to `nitroui/android/signing/keystore.jks` (formerly
`mobile/credentials/android/keystore.jks`)

- `credentials.json` — both gitignored, contain plaintext passwords) and
  parsing the JKS file's leaf certificate directly with a small Node script
  (JKS stores the cert chain as cleartext DER; only the private key blob
  itself is encrypted, so no keystore password was even needed).

Google Cloud Android OAuth client status:

- Preview/Production (`com.lumvyr.zakattracker` + its SHA-1 above): **created**, 2026-08-27.
- Development, **EAS cloud build** (`com.lumvyr.zakattracker.dev` +
  `59:08:...`): **created** — the `DEVELOPER_ERROR` this used to cause is
  fixed; Connect Google Drive / Backup Now / Load Backup / Restore are all
  verified working end-to-end on an EAS-built `development` install (see
  `plan.md`'s Phase 11 status).
- Development, **local build** (`com.lumvyr.zakattracker.dev` +
  `5E:8F:...`): **not created yet** — see the local debug SHA-1 note in the
  Summary table above. A locally-built dev install will hit
  `UnregisteredOnApiConsole` on Google Sign-In until this is added.

## Android package names (per eas.json build profile)

| Profile                 | Package (applicationId)       | Set via                                    |
| ----------------------- | ----------------------------- | ------------------------------------------ |
| `development`           | `com.lumvyr.zakattracker.dev` | `app.config.js`, `APP_VARIANT=development` |
| `preview`, `production` | `com.lumvyr.zakattracker`     | `app.config.js` default (no `APP_VARIANT`) |

## iOS bundle identifiers — added, not yet built (uncommitted)

`app.config.js` now sets `ios.bundleIdentifier` with the same dev/prod
split as the Android `package`:

| Profile                 | Bundle identifier             |
| ----------------------- | ----------------------------- |
| `development`           | `com.lumvyr.zakattracker.dev` |
| `preview`, `production` | `com.lumvyr.zakattracker`     |

This is local, working-tree config only — nothing has been committed,
built, or submitted for iOS yet. There is no Apple Developer account
signing identity, provisioning profile, or iOS Google OAuth client
registered anywhere. Do not assume an iOS build will succeed until that
setup is done. `eas.json`'s `preview` profile also picked up an explicit
`"distribution": "internal"` (previously unset, which for iOS would
otherwise default toward store/App Store Connect distribution) —
untested against a real iOS build so far.

## Keystores (`eas credentials -p android`)

| Build Credentials name | SHA-1                                                         | Created          | Used by                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RSRh8UH4-J`           | `51:84:6B:9B:9B:15:7A:CC:AF:4E:62:41:08:CF:C2:E3:CD:F4:65:1B` | 2026-08-27 (new) | Currently the **default** keystore — used by both `development` AND `preview` builds as of 2026-08-28. May differ from whatever signed the preview app already on the test device (see note below). |
| `Ii7y7lbNWZ`           | `D4:09:9A:F0:B6:63:78:DA:5C:BB:42:A3:E3:55:8A:E6:45:BA:F9:74` | ~5 months ago    | Unconfirmed which profile/build this belonged to — not worth digging further (see note below)                                                                                                       |
| `m0Jo5A5T6M`           | `31:CF:F9:C3:C0:65:BD:40:8B:0E:1C:28:4A:9A:4D:14:0E:74:4D:85` | ~5 months ago    | Same as above                                                                                                                                                                                       |

**Resolved:** credentials in EAS are keyed by Android package name
(applicationId), not by build profile name. `RSRh8UH4-J` was created
_before_ the `app.config.js` package split, while `development` and
`preview`/`production` still shared `com.lumvyr.zakattracker` — so it
became that package's real, permanent signing identity going forward
(confirmed: the `preview` build on 2026-08-28 used it). The Android OAuth
client already registered for `com.lumvyr.zakattracker` + this SHA-1 is
therefore correct, no fix needed there.

Once the package split took effect, building `development`
(`com.lumvyr.zakattracker.dev`, a package with no prior keystore) made EAS
auto-generate a **new, separate keystore in the cloud** for it — confirming
the "keyed by package name" theory. Its SHA-1 (`59:08:...`, see the Summary
table above) has since been fetched and registered as a second Android
OAuth client for `com.lumvyr.zakattracker.dev` — done, no longer pending.

If the existing preview app on the test device happens to have been signed
with a different (older) keystore than `RSRh8UH4-J`, Android will simply
refuse the update install rather than deleting its data — safe to just try
installing and see.

## Google Cloud OAuth clients

Project: `cogent-tract-427403-q8` (project number 429470441903), confirmed
2026-12-12 from the Android dev client's JSON. Note an unrelated project
`financial-app-506506` also exists in the same browser profile — picking that
one shows an empty Clients page; always switch to `cogent-tract-427403-q8`.

| Type            | Package / audience             | Fingerprint                                                   | Status                                                                                                                                                                                       |
| --------------- | ------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android         | `com.lumvyr.zakattracker`      | `51:84:6B:9B:9B:15:7A:CC:AF:4E:62:41:08:CF:C2:E3:CD:F4:65:1B` | Created 2026-08-27. Confirmed correct — this is `preview`/`production`'s real, permanent signing identity going forward.                                                                     |
| Android         | `com.lumvyr.zakattracker.nitro` | `E7:63:D4:A1:33:66:20:4A:31:5B:A2:86:73:E7:71:3A:4A:5D:42:9B` | **Needs to be created (2026-12-19).** New locally generated NitroUI preview keystore (`android/signing/keystore.jks`) used by `scripts/build-apk.ps1 -Env nitro` / `bun run apk:nitro`. Register this package + fingerprint in Google Cloud Console, otherwise Google Sign-In fails with “Google sign-in was cancelled.” |
| Android         | `com.lumvyr.zakattracker.dev`  | `59:08:5C:AD:38:82:8B:AF:38:D0:30:F1:CA:AA:57:F7:34:A5:8B:87` | Created. Confirmed working — Google Sign-In no longer throws `DEVELOPER_ERROR` in the dev build. This is the **EAS cloud** build's SHA-1.                                                    |
| Android         | `com.lumvyr.zakattracker.dev`  | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` | **Not created yet.** This is the **local build** (`expo run:android`) SHA-1, from `android/app/debug.keystore`. Causes `UnregisteredOnApiConsole` on locally-built dev installs until added. |
| Android         | `com.lumvyr.zakattracker.dev`  | `51:84:6B:9B:9B:15:7A:CC:AF:4E:62:41:08:CF:C2:E3:CD:F4:65:1B` | Created (confirmed 2026-12-12, client "Finance Tracker Dev"). Covers the **local `build-apk.ps1 -Env development`** APK, signed with the same EAS keystore (`credentials.json`) as preview/production. |
| Web application | n/a (not signing-key-specific) | n/a                                                           | Created 2026-12-12 as "Finance Web" (replaces the deleted 2026-08-27 client). Client ID: `429470441903-0hli59j0ihunjo0qieos2rf3v0ufdcss.apps.googleusercontent.com`. This is the audience for ID tokens: mobile `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` + server `GOOGLE_CLIENT_ID` must both equal it. No redirect URIs/Javascript origins are needed (native ID-token flow only). |

## `.env` (local, gitignored)

```
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=429470441903-0hli59j0ihunjo0qieos2rf3v0ufdcss.apps.googleusercontent.com
```

**Do not add `APP_VARIANT` here.** `eas build` loads `.env` locally to
resolve `app.config.js` _before_ uploading, regardless of `--profile` — a
blanket `APP_VARIANT=development` in `.env` leaked into `preview`/
`production` builds too. Confirmed via `eas build:list --json`: a preview
build submitted while that line was present had the exact same project
`fingerprint.hash` as the concurrent development build, meaning EAS treated
them as the same native build and served the `.dev`-package artifact for
both (this is why an early preview APK showed up as "Zakat Tracker (Dev)").

A local `mobile/.env` (gitignored) does exist for `EXPO_PUBLIC_*` vars only
(`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_DEV_RESET_SECRET`) — still no
`APP_VARIANT`/`EXPO_PUBLIC_DATA_API_URL` in it. The data-source switch is shown
in every build regardless (`dataSourceControlsVisible()` always returns true),
so plain `bunx expo start` needs no variant env for it.

If you specifically need the Metro-served config to carry the dev package
name/scheme (e.g. Expo Go, or a fresh `expo run:android` prebuild), pass it
inline instead so it never touches `eas build`:

```
# bash / git-bash
APP_VARIANT=development npx expo start --dev-client --port 8081

# PowerShell
$env:APP_VARIANT="development"; npx expo start --dev-client --port 8081
```

## EAS-hosted environment variables (`eas env:list --environment <name>`)

`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` registered (plaintext, project scope) for:

- `development` — confirmed, used by the `development` build profile
- `preview` — registered, but **not actually used**: the `preview` build
  profile resolves to the `production` EAS environment, not `preview`
  (confirmed from build logs — "Resolved 'production' environment for
  the build")
- `production` — registered 2026-08-28, this is the one `preview` and
  `production` build profiles actually read from

## Build variants and server mode

There is no separate `server` package/variant (removed — preview/production already carry server mode).
Only two package identities exist:

| Profile | Package / bundle id | App name | Scheme |
| --- | --- | --- | --- |
| `development` | `com.lumvyr.zakattracker.dev` | Zakat Tracker (Dev) | `zakattrackerdev` |
| `preview`, `production` | `com.lumvyr.zakattracker` | Zakat Tracker | `zakattracker` |

- Server mode is available in every build: the "Data source" switch in Backup is always shown
  (`dataSourceControlsVisible()` in `local/data-source.ts` always returns true; the toggle defaults to this phone).
  There is no server-address UI — the address is the baked-in `EXPO_PUBLIC_DATA_API_URL` or `DEFAULT_SERVER_URL`.
  In Server mode every screen reads and writes the data server (`local/remote/*`) instead of this phone's SQLite.
  The Backup screen has "Import to server" and "Copy server data to this phone" (replaces the phone's data, after
  a safety snapshot).
- Every build allows plain `http://` (Android `usesCleartextTraffic` via `plugins/with-cleartext-traffic.js`; iOS
  `NSAllowsLocalNetworking`), because server mode may point at a plain-http LAN address in any build.
- Addresses are baked per profile via `EXPO_PUBLIC_DATA_API_URL` (public value — see the security note in the
  `mobile/.env` header; it ships in the JS bundle either way):
  - **development**: this PC's Tailscale MagicDNS name `http://rog.tail17f198.ts.net:3000`. Also the fallback
    `DEFAULT_SERVER_URL` (`local/data-source.ts`) when nothing is baked in, so plain `bunx expo start` (Metro,
    no baked env) talks to this PC. Its Tailscale IPv4 (`100.108.210.22` at time of writing) also works but
    the name is preferable — it follows the device even if the node is re-registered.
  - **preview / production**: the production server `https://finance-server.sidqi.me`
    (public HTTPS via Cloudflare; preview shares the production profile/package, so it uses the
    production address, also the `PRODUCTION_SERVER_URL` fallback in `local/data-source.ts`).
  Production works on any network with no tunnel needed. The dev name above is stable across DHCP
  changes and reboots (phone needs the Tailscale app connected), and its plain-http traffic runs
  inside the encrypted WireGuard tunnel. Replace the production URL with the staging https URL
  once that exists.
- Three build paths bake the address and must be kept in sync: `eas.json` profile `env` (EAS builds),
  `scripts/build-apk.ps1` (local builds), and `.github/workflows/ios-unsigned.yml` (direct xcodebuild bypasses
  `eas.json`). Local build: `powershell -File mobile/scripts/build-apk.ps1 -Env preview|production [-ServerUrl https://<staging>]`.
  For preview/production the address is `-ServerUrl`, else the `EXPO_PUBLIC_DATA_API_URL` shell env, else the production
  name above; `-Env development -Release` bakes the rog address (debug dev-client builds load JS from Metro
  instead, so Metro's own process env decides). To run Metro against production temporarily, set the shell env
  inline (`$env:EXPO_PUBLIC_DATA_API_URL="https://finance-server.sidqi.me"; bunx expo start`) —
  never via `.env`. The script refuses localhost/127.x/0.0.0.0 for preview/production.
- The address comes from the build (`-ServerUrl`/`EXPO_PUBLIC_DATA_API_URL`) or, for development/`expo start`,
  `DEFAULT_SERVER_URL`; there is no address field in the app to change it. `purgeLegacyDataSourceKey()` discards
  any address saved by an older build at startup. Do not put `EXPO_PUBLIC_DATA_API_URL` or `APP_VARIANT` in `.env`.
- The server must be reachable at the address: it binds all interfaces on `PORT` (default 3000), so the LAN IP,
  the Tailscale name/IP, and localhost all reach it from this PC. Windows Firewall must allow that port for LAN
  access. Via Tailscale the phone does not need the same Wi-Fi — only the Tailscale app connected (MagicDNS on
  for the `.ts.net` name) — and the trip is WireGuard-encrypted even though the app-level scheme is `http://`.
- `eas.json` profiles: `development`, `preview`, `production` (plus `preview-testflight`). Like development/preview, do not run
  EAS builds without the owner's go-ahead.

- **No LAN rediscovery (removed 2026-12-11).** The old subnet scan (`local/server-discovery.ts`) probed home-router ranges
  for a moved DHCP address; with the stable Tailscale MagicDNS name it could never find the server and only delayed the
  offline mirror fallback when the server was unreachable. Unreachable now fails straight to the mirror (reads) / queue (writes).

