# Environment / Credentials Reference

Not committed logic, just a reference sheet for the Android package names,
signing keystores, and Google Cloud OAuth setup used across build profiles.
Keep this updated whenever credentials change — it's the fastest way to
avoid signature-mismatch install failures.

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
existing keystore", saved to `mobile/credentials/android/keystore.jks`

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

Project: whatever was created in Google Cloud Console for this app (no
project ID recorded here — check console.cloud.google.com).

| Type            | Package / audience             | Fingerprint                                                   | Status                                                                                                                                                                                       |
| --------------- | ------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android         | `com.lumvyr.zakattracker`      | `51:84:6B:9B:9B:15:7A:CC:AF:4E:62:41:08:CF:C2:E3:CD:F4:65:1B` | Created 2026-08-27. Confirmed correct — this is `preview`/`production`'s real, permanent signing identity going forward.                                                                     |
| Android         | `com.lumvyr.zakattracker.dev`  | `59:08:5C:AD:38:82:8B:AF:38:D0:30:F1:CA:AA:57:F7:34:A5:8B:87` | Created. Confirmed working — Google Sign-In no longer throws `DEVELOPER_ERROR` in the dev build. This is the **EAS cloud** build's SHA-1.                                                    |
| Android         | `com.lumvyr.zakattracker.dev`  | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` | **Not created yet.** This is the **local build** (`expo run:android`) SHA-1, from `android/app/debug.keystore`. Causes `UnregisteredOnApiConsole` on locally-built dev installs until added. |
| Android         | `com.lumvyr.zakattracker.dev`  | `51:84:6B:9B:9B:15:7A:CC:AF:4E:62:41:08:CF:C2:E3:CD:F4:65:1B` | Needed for the **local `build-apk.ps1 -Env development`** APK, which is signed with the same EAS keystore (`credentials.json`) as preview/production. Without it, Connect Google Drive fails with `DEVELOPER_ERROR`. Add via Google Auth Platform → Clients → Create client. |
| Web application | n/a (not signing-key-specific) | n/a                                                           | Created 2026-08-27. Client ID: `429470441903-jl8bfdj693pvt6aaj3lrmtcjukc19bd2.apps.googleusercontent.com`                                                                                    |

## `.env` (local, gitignored)

```
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=429470441903-jl8bfdj693pvt6aaj3lrmtcjukc19bd2.apps.googleusercontent.com
```

**Do not add `APP_VARIANT` here.** `eas build` loads `.env` locally to
resolve `app.config.js` _before_ uploading, regardless of `--profile` — a
blanket `APP_VARIANT=development` in `.env` leaked into `preview`/
`production` builds too. Confirmed via `eas build:list --json`: a preview
build submitted while that line was present had the exact same project
`fingerprint.hash` as the concurrent development build, meaning EAS treated
them as the same native build and served the `.dev`-package artifact for
both (this is why an early preview APK showed up as "Zakat Tracker (Dev)").

For local dev-client testing, pass it inline instead so it never touches
`eas build`:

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

## The `server` build (third variant: preview, development, server)

`APP_VARIANT=server` gives a preview-style (release) build that is meant to talk to the data server
(`scriptc-backend`). It installs next to the other two.

| Profile | Package / bundle id | App name | Scheme |
| --- | --- | --- | --- |
| `development` | `com.lumvyr.zakattracker.dev` | Zakat Tracker (Dev) | `zakattrackerdev` |
| `preview`, `production` | `com.lumvyr.zakattracker` | Zakat Tracker | `zakattracker` |
| `server` | `com.lumvyr.zakattracker.server` | Zakat Tracker (Server) | `zakattrackerserver` |

- Local build: `powershell -File mobile/scripts/build-apk.ps1 -Env server [-ServerUrl http://<ip>:3000]`. The address is
  `-ServerUrl`, else `EXPO_PUBLIC_DATA_API_URL`, else this computer's LAN IP (the adapter with a default gateway) + port 3000.
  It is always an IP address: on a phone `localhost` is the phone. The script refuses localhost/127.x/0.0.0.0.
- The address is baked into the build but can be changed in the app (Backup screen, "Data server" > Server address)
  because a DHCP lease can change the computer's IP. Do not put `EXPO_PUBLIC_DATA_API_URL` or `APP_VARIANT` in `.env`.
- The server must listen on the LAN (it binds all interfaces on `PORT`, default 3000), Windows Firewall must allow that
  port, and the phone must be on the same Wi-Fi. Tailscale (`100.x`) addresses also work from a phone on the tailnet.
- The server build allows plain `http://` (Android `usesCleartextTraffic` via `plugins/with-cleartext-traffic.js`; iOS
  `NSAllowsLocalNetworking`). The other variants keep the platform defaults.
- `eas.json` has a `server` profile too (internal APK, `APP_VARIANT=server`). Like development/preview, do not run it without
  the owner's go-ahead.
- **Google Sign-In / Drive backup in the server build needs its own Android OAuth client** for `com.lumvyr.zakattracker.server`
  with the SHA-1 of whatever signs it (the local script signs with the EAS keystore, SHA-1 `51:84:6B:...:CD:F4:65:1B`). Until it is
  added, Connect Google Drive fails with `DEVELOPER_ERROR`, as for the `.dev` package. Not created yet.
- The "Data source (temporary)" switch and address field show in the development and server builds, and in any build made with
  `DATA_SERVER=1` (`extra.dataServer` in `app.config.js`). In Server mode every screen reads and writes the data server
  (`local/remote/*`) instead of this phone's SQLite. The Backup screen has "Import to server" and "Copy server data to this phone"
  (replaces the phone's data, after a safety snapshot).

- **The address follows the computer.** When a request cannot reach the saved address, the app searches the network for the server
  (`local/server-discovery.ts`): the /24 of the saved and built-in address first, then the usual router ranges, asking each address for
  `GET /health` and accepting only `{ app: "finance-server" }`. It saves the address it finds and retries, so a changed DHCP address
  needs no rebuild and no typing. The Backup screen has a "Find server" button for the same search. It needs the server running, the
  firewall open on the port and the same Wi-Fi; a Tailscale name (`http://<pc>.<tailnet>.ts.net:3000`) is the alternative that never changes.

### `DATA_SERVER=1` (preview build with the switch)

`DATA_SERVER=1` gives the preview build (`com.lumvyr.zakattracker`) the same data-source switch, address field and plain-http access
as the `server` build, without a package of its own. The `preview` profile in `eas.json` sets it. For a local build set it in the
shell (`$env:DATA_SERVER = "1"` in PowerShell, `DATA_SERVER=1` in bash), not in `.env`. The `production` profile does not set it,
so release builds never show the switch.
