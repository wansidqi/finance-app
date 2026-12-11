# NitroUI migration plan — Finance Notifier (Zakat Tracker)

Status: **scaffold created, no app code ported yet.**
Last updated: 2026-12-11.

## 1. Goal and non-goals

Port the Expo/React Native app in `../mobile/` to NitroUI (`nitoui/`, this folder)
for native main-thread rendering performance, keeping feature parity: same data
model, same server protocol, same user workflows.

Non-goals for the migration itself:

- No feature changes, redesigns, or copy changes. Behaviour differences are
  bugs to fix, not improvements to sneak in.
- The Expo app in `../mobile/` stays buildable and is the reference oracle
  until the NitroUI build passes the in-place upgrade test (Phase 6).
- No EAS builds. Local Android builds only, and only with explicit permission
  (see `../mobile/AGENTS.md`). iOS builds require a Mac or a macOS CI runner;
  this machine is Windows.

## 2. Current state

- Source app: `../mobile/` at git `938fe7e` on `main` (working tree had an
  unrelated modification in `mobile/local/__tests__/parity.live.test.ts` when
  scaffolding was done). Expo SDK 54, React Native 0.81.5, New Architecture on.
- Target app: this folder, scaffolded with `bunx create-nitro-ui@latest nitoui`
  on 2026-12-11.
- SDK: NitroUI **0.6.0** (`nitro-ui-cli`, `nitro-ui-renderer`,
  `nitro-ui-navigation`, `nitro-ui-core`, `nitro-ui-glass`, `nitro-links` —
  see `package.json`). Before working here, run
  `bun run nitro-ui upgrade --json` (per `AGENTS.md`); at scaffold time it
  reported both platforms `current` (adopted/required native revision 2).
- Verified at scaffold time: `bun install` + `nitro-ui prepare` passed and
  `bun run typecheck` passes on the untouched starter (`src/App.tsx`).
- App identifiers are still the starter defaults
  (`applicationId`/bundle ID `com.example.nitoui`,
  `android/app/build.gradle.kts`, `ios/NitroUI.xcodeproj/project.pbxproj`).
  Keep them distinct while both apps are installed side by side; align to
  `com.lumvyr.zakattracker` only for the Phase 6 in-place upgrade test.
- Toolchain on this machine (verified): Bun 1.4.5, JDK 17.0.20, Android SDK 36
  (`%ANDROID_HOME%`), NDK 29.0.14206865, CMake, Ninja, Python 3.11, `adb`.
  Android is buildable locally; iOS is not (needs Apple Silicon Mac + Xcode 27).

## 3. What carries over unchanged

From the codebase audit of `../mobile/` (324 TS/TSX files, ~38k lines):

- **175 files with no React Native / Expo / uniwind import** (~16.5k lines):
  domain logic, types (`interface/`), most of `local/` services' SQL and
  business rules, server client contracts, jotai atoms, react-query usage.
  These move by copy/import, after checking transitive imports for hidden
  RN/Expo usage (e.g. globals captured at import time in shared clients).
- **149 host-coupled files** (~25.5k lines) import `react-native`, `expo*`,
  `@expo/*`, `react-native-*`, or uniwind. These are rewritten against
  `nitro-ui-renderer` / `nitro-ui-navigation` / directory packages (Section 5).
- Assets, fonts (Sora / Plus Jakarta Sans files), design tokens
  (`../mobile/constants/palette.ts`, `global.css` `@theme`), and the SQLite
  schema + 33 migrations in `../mobile/local/db.ts` are product truth and are
  retained; only the host APIs around them change.

Rules from the NitroUI migration skill (`.agents/skills/nitro-ui-migrate-react-native/`):

- Start each flow at the real caller in the Expo app; follow queries, actions,
  and native dependencies to the first host dependency, then translate.
- Keep the starter `registerApp` entry (`src/index.tsx`); wire providers
  (jotai, react-query) and routes into it.
- If a helper buried in an RN component is needed by both hosts, extract it to
  a shared module and have both call it.
- For each flow, exercise the same action and data in both builds and compare;
  verify the persisted result and the way back.

## 4. Phases

### Phase 0 — Scaffold (done)

- [x] `bunx create-nitro-ui@latest nitoui` from repo root; dependencies
  installed; `nitro-ui prepare` generated bindings.
- [x] `bun run nitro-ui upgrade --json` → `current` on both platforms.
- [x] `bun run typecheck` → passes.
- [ ] First run on an Android emulator/device (`bun run start`, press `a`)
  — pending user permission for a native build.
- [ ] Decide side-by-side identifiers now (`com.example.nitoui` is fine);
  record the final production identifiers (`com.lumvyr.zakattracker`,
  dev suffix variant) for Phase 6/7.

### Phase 1 — Storage foundation (unblocks most services)

1. **SQLite:** add `nitro-sqlite` (Margelo, from nitro.directory) at the exact
   alpha version (`bun add --exact nitro-sqlite@alpha`), run
   `bun run nitro-ui prepare`, rebuild.
   - Write a thin adapter exposing the subset `../mobile/local/db.ts` uses
     (`openDatabaseAsync`, `execAsync`, `getAllAsync`, `getFirstAsync`,
     `runAsync`, `closeAsync`, `PRAGMA busy_timeout`, WAL checkpoint) over
     nitro-sqlite's `open/execute/executeAsync`. Keep `SCHEMA`, `MIGRATIONS`,
     and `CURRENT_SCHEMA_VERSION` byte-identical.
   - Storage path: nitro-sqlite uses iOS Documents (or Application Support via
     `NitroSQLite_DatabaseLocation`) and Android `filesDir`. Record where
     expo-sqlite puts `finance-notifier.db` on a real install; Phase 6 needs
     either the same path or a one-time copy-forward migration.
2. **Secure store:** add `nitro-keychain` (Keychain on iOS, Keystore-backed
   storage on Android). Adapt `../mobile/local/data-source.ts` /
   `server-session` storage calls behind the same internal interface.
   - iOS: same Keychain generic-password class — verify existing items are
     readable with the chosen `service`/account naming.
   - Android: expo-secure-store uses EncryptedSharedPreferences; nitro-keychain
     uses DataStore. Plan a one-time read-old/write-new migration, or accept
     sign-in again on upgrade (product decision, record it).
3. Smoke test: fresh install → create asset/transaction → kill → reopen →
   data present; backup export → restore round trip.

### Phase 2 — Transaction capture (custom native module, highest reuse)

Port `../mobile/modules/transaction-capture/` to a local Nitro module
(`bun run nitro-ui module TransactionCapture`, lives in `Modules/`):

- Android: copy `PaymentNotificationListener.kt`, `CaptureStore.kt`,
  `ListenerLog.kt`, `PackageReplacedReceiver.kt` and the module's
  `AndroidManifest.xml` (service + `MY_PACKAGE_REPLACED` receiver) almost
  verbatim into the new `android/` project. Rewrite only the Expo glue
  (`TransactionCaptureModule.kt`): `Module()` definition →
  generated `HybridTransactionCaptureSpec`; `appContext.reactContext` →
  application `Context`; `sendEvent("onCapture")` → Nitro event/callback.
  If an Activity is needed at startup, use a `NitroActivityInitializer`
  (see the native-modules guide).
- iOS: rewrite `TransactionCaptureModule.swift` (ExpoModulesCore) as a
  `HybridObject` implementation; keep the `UserDefaults` queue
  (`transactionCapture.queue`) logic unchanged. Copy
  `../mobile/plugins/ios/LogCardPaymentIntent.swift` directly into the Xcode
  app target — no prebuild plugin needed.
- TS: `modules/transaction-capture/index.ts` keeps its public shape
  (`CapturedEvent`, `peekQueue`, `ackQueue`, `addCaptureListener`, health
  checks); only the native binding import changes, so
  `components/transactions/capture-sync.tsx` and recorders stay untouched.
- Verify: grant notification access on a test device, receive a real bank
  alert, accept the captured payment, dismiss/ignore path, listener-gap log.

### Phase 3 — Platform services (directory packages)

Install and wire, each behind the existing service wrapper so callers don't
change (versions per nitro.directory at plan time; pin exact versions and run
`bun run nitro-ui prepare` + rebuild after each add):

| Expo/RN usage in `../mobile/` | NitroUI package |
|---|---|
| `expo-notifications` (5 files) | `nitro-ui-notifications` — permissions, channels, scheduling, categories, APNs/FCM tokens. Needs `Notifications.install()` in `AppDelegate` before module registration + a `SceneDelegate` subclass on iOS (see its README). |
| `expo-file-system` (7) | `nitro-ui-file-system` |
| `expo-sharing` (4) | `nitro-ui-share` |
| `expo-clipboard` (2) | `nitro-ui-clipboard` |
| `expo-haptics` (1) | `nitro-ui-haptics` |
| `expo-image-picker` (3) | `nitro-ui-image-picker` (or `nitro-ui-media-picker`) |
| `expo-location` (nisab state) | `nitro-ui-location` (or `nitro-geolocation`) |
| `@react-native-google-signin` (1) | `nitro-google-signin` — Credential Manager (Android) / Google Sign-In SDK (iOS); re-add client IDs + iOS URL scheme natively |
| Runtime permissions (ad hoc) | `nitro-ui-permissions` |
| `expo-splash-screen`, `expo-status-bar` | `nitro-ui-splash-screen`, `nitro-ui-status-bar` (plus native launch screen) |
| OTA updates (`expo-updates`, currently disabled) | `nitro-ui-torq` — only if OTA is wanted later |

### Phase 4 — Remaining gaps (custom Nitro modules in `Modules/`)

No directory package found for these; scaffold with
`bun run nitro-ui module <Name>` following `.agents/skills/nitro-ui-native-code/`:

1. **Background tasks** — `expo-background-task` + `expo-task-manager` used by
   `services/*-background-task.ts` (zakat, reminders, backup). Design decision
   required: `nitro-ui-notifications` runs **no JS in the background**, so
   rescheduling logic that reads the DB in the background must move to native
   scheduling (time triggers set while the app is in the foreground) or a
   native `HybridObject` using WorkManager (Android) / `BGTaskScheduler` (iOS)
   that does the minimal work natively and defers the rest to next launch.
   Record the decision before building this.
2. **Document picker** — `expo-document-picker` (document vault). Wrap Android
   Storage Access Framework / iOS `UIDocumentPickerViewController`.
3. **WebView** — `react-native-webview` (1 file, document preview). Custom
   native view (`WKWebView` / Android `WebView`) via `registerView`.
4. **Date/time picker** — `@react-native-community/datetimepicker` (2 files).
   Check the renderer/`storybook-nitroui-controls` date control first
   (`.agents/skills/nitro-ui-missing-api/` if it falls short).
5. **Crypto helpers** — `expo-crypto` (3 files) + `aes-js`. `aes-js` is pure
   TS and carries over; replace `expo-crypto` calls (random/digest) with a
   small `HybridObject` (CryptoKit / `SecureRandom` + `MessageDigest`) or a
   pure-TS equivalent if the call sites allow.
6. **PDF preview** — `react-native-pdf` (1 file). Evaluate
   `nitro-ui-pdf-editor` (PoDoFo editor) for read-only preview coverage;
   otherwise a native viewer view (PDFKit / `PdfRenderer`).

### Phase 5 — UI port (largest surface)

- **Renderer:** swap `react-native` imports (118 files) to
  `nitro-ui-renderer`. Layout moves from `style`/`className` to the `layout`
  prop; paint properties (`background`, `cornerRadius`, shadows, gradients)
  go to `style`. Gestures use built-in recognizers
  (`TapGestureRecognizer`, pan, etc.) instead of
  `react-native-gesture-handler` (3 files).
- **Styling decision (pick one in the pilot, then commit):**
  - `nitrowind` — Tailwind v4 classes compile to NitroUI `layout`/`style`;
    closest to current uniwind usage, supports CSS variables/themes.
  - `@nucss/core` + `@nucss/tailwind` — real CSS cascade compiled ahead.
  Either way, port the tokens in `../mobile/global.css` (`@theme` colors,
  font families) into the chosen system's theme; remove uniwind.
  Gradient surfaces can use native `View` gradient `background` (replaces
  `expo-linear-gradient`, 11 files).
- **Navigation:** rebuild with `nitro-ui-navigation`
  (`createStackNavigator` + `createBottomTabNavigator`, typed route map).
  Replaces expo-router file routes (`../mobile/app/`, 27 route files),
  including the `(tabs)` shell, pushed tab screens, `asset/[id]` /
  `liability/[id]` detail routes, the server sign-in gate overlay
  (`ServerSignInGate`), deep-link scheme `zakattracker` / `zakattrackerdev`,
  and Android predictive back. Parity-check every path: open, main action,
  back — per the migration skill.
- **Icons:** no Ionicons equivalent in the directory. Map `@expo/vector-icons`
  usages (47 files) to SF Symbols (iOS) / Material Symbols or bundled SVGs
  (Android), rendered via `nitro-ui-svg` where custom paths are needed.
  Starter `src/App.tsx` already shows the pattern
  (`Platform.select({ ios: { sfSymbol }, android: icon } )`).
- **Fonts:** register Sora / Plus Jakarta Sans as native resources (Xcode /
  Android `res`) instead of `expo-font`/`useFonts`; drop the font-loading gate
  in `../mobile/app/_layout.tsx` or re-express it against the native load.
- **Lists:** the Expo app renders 47 `ScrollView`s and zero `FlatList`s.
  NitroUI's native `List` renders rows before they enter the screen — port
  transaction/activity/asset lists to it and measure; this is where most of
  the perceived-speed win should appear. (Independent of migration: the same
  virtualisation is the fallback/comparison point in RN.)
- **Animation:** `react-native-reanimated` (25 files) has no direct port.
  `nitro-motion` (pure-TS MotionValues/springs, no native code) is the
  candidate; `FadeIn`-style enter animations and layout transitions need
  per-screen translation. Respect `useReducedMotion` equivalents.
- **Keyboard/safe area:** use NitroUI core safe-area/keyboard handling
  (replaces `react-native-keyboard-controller`, 9 files, and
  `react-native-safe-area-context`, 6 files); verify the transaction and
  asset edit sheets behave identically with the keyboard open.
- **Web target is dropped** (`../mobile/app.config.js` web config,
  `react-native-web`): NitroUI is iOS/Android only. Confirm no web release
  obligation before deleting the Expo web config at cutover.

Port order inside this phase (each flow verified against the Expo build
before moving on): app shell + providers + sign-in gate → transactions
(list + capture review) → home/assets → zakat → goals/commitments →
document vault → reports → reminders → backup → settings/theme → dev tools.

### Phase 6 — Data migration and in-place upgrade test

For a replacement that reaches existing users, before cutover:

- Same production identifiers (`com.lumvyr.zakattracker`), compatible signing,
  same storage. Install the NitroUI build over a real Expo install with:
  a signed-in server session, local data at schema v33, a pending captured
  payment, theme/dock settings, notification schedule, backup settings.
- Verify each persisted item survives (SQLite file, keychain items,
  UserDefaults capture queue, filesDir documents, MMKV if adopted for
  non-sensitive prefs — note MMKV is unencrypted, never for tokens).
- Verify deep links (`zakattracker://…`) and the Android notification
  listener permission/binding after upgrade.
- Any one-time copy-forward (DB path, secure-store format) ships as a
  migration step guarded by a stored version flag, idempotent on re-run.

### Phase 7 — Build and release (replaces EAS)

- Android: `android/` Gradle project is permanent; application ID, version,
  signing config, and build variants (dev `.dev` suffix parity) live there.
  `bun run android --build-only --release` or Android Studio; CI via
  GitHub Actions (Windows/Linux runner is fine for Android).
- iOS: Xcode project with bundle ID, signing team, capabilities
  (push notifications, background modes, App Intents), Info.plist keys
  (location/photo usage strings from `../mobile/app.config.js` plugins,
  `NSAppTransportSecurity` local-networking, Face ID if keychain biometrics
  are used). Build on a Mac or macOS CI runner.
- Manifest/plist parity checklist: cleartext HTTP to LAN data server
  (`android:usesCleartextTraffic`), `INTERNET`, location, photo permissions,
  notification icons/meta-data (drop the `expo.modules.*` entries), splash
  assets, adaptive icons. Drop permissions nothing uses
  (e.g. `RECORD_AUDIO`/`SYSTEM_ALERT_WINDOW` present in the Expo manifest).
- `APP_VARIANT` behaviour from `../mobile/app.config.js` becomes Gradle
  product flavors / Xcode schemes; the baked data-server address flow
  (`../mobile/scripts/build-apk.ps1`) is replaced by build-time env/config
  in the native build.
- Keep release source maps/symbols per the NitroUI builds guide once
  release builds exist.

### Phase 8 — Performance comparison and cutover

- Same device, same data set: cold start to first interactive screen,
  home scroll (long transaction list fling), zakat screen open, backup
  export of a large vault. Compare against the Expo build at `938fe7e+`.
- Cutover when: all flows in Section 5 verified on Android (emulator +
  physical device), iOS verified on a Mac at least once, Phase 6 upgrade
  test passes, and no open P0/P1 parity gaps.
- Then delete or archive `../mobile/` Expo config (keep history in git),
  remove `expo*`/`react-native*` dependencies, and update the repo README.

## 5. Directory packages adopted (nitro.directory)

Source: https://nitro.directory (registry API `nitro.directory/api/data`).
Versions below are as listed at plan time; pin exactly and re-run
`bun run nitro-ui prepare` after adding any of them.

Core-adjacent: `nitro-sqlite` (alpha, exact-pin), `nitro-keychain`,
`nitro-ui-notifications`, `nitro-ui-file-system`, `nitro-ui-image-picker`,
`nitro-ui-location`, `nitro-google-signin`, `nitro-ui-share`,
`nitro-ui-clipboard`, `nitro-ui-haptics`, `nitro-ui-permissions`,
`nitro-ui-splash-screen`, `nitro-ui-status-bar`, `nitro-mmkv` (non-sensitive
prefs only), `nitro-networking` (fetch globals — check axios call sites),
`nitro-ui-svg`, `nitro-motion`, `nitro-ui-lottie` if needed,
`nitro-ui-charts` (reports, if chart work is in scope),
`nitrowind` **or** `@nucss/core`+`@nucss/tailwind` (Phase 5 decision),
`nitro-ui-pdf-editor` (Phase 4 evaluation), `nitro-ui-torq` (optional OTA).

Explicitly out: `nitro-ui-webrtc*`, `nitro-ui-admob`, maps, screen-sharing —
not used by this app.

## 6. Package mapping summary (Expo/RN → NitroUI)

| Current (`../mobile/package.json`) | Files | Destination |
|---|---|---|
| `expo`, `expo-router`, `@react-navigation/*` | 18+ | `nitro-ui-navigation`, hand-written route map |
| `expo-sqlite` | 6 | `nitro-sqlite` + adapter shim (Phase 1) |
| `expo-secure-store` | 3 | `nitro-keychain` (Phase 1) |
| `expo-notifications` | 5 | `nitro-ui-notifications` (Phase 3) |
| `expo-background-task`, `expo-task-manager` | 3+3 | Custom module; design decision (Phase 4.1) |
| `expo-file-system`, `expo-sharing`, `expo-clipboard`, `expo-haptics` | 7/4/2/1 | `nitro-ui-file-system` / `-share` / `-clipboard` / `-haptics` |
| `expo-image-picker` | 3 | `nitro-ui-image-picker` |
| `expo-document-picker` | 3 | Custom module (Phase 4.2) |
| `expo-location` | 1+config | `nitro-ui-location` |
| `@react-native-google-signin` | 1 | `nitro-google-signin` |
| `expo-crypto` (+ `aes-js`) | 3+1 | Custom small module; `aes-js` carries over |
| `expo-font`, `@expo-google-fonts/*` | 5 | Native font resources |
| `@expo/vector-icons`, `expo-symbols` | 47+2 | SF/Material Symbols + `nitro-ui-svg` |
| `expo-linear-gradient` | 11 | Native gradient `View` background |
| `expo-image` | 1 | `nitro-ui-renderer` `Image` |
| `expo-splash-screen`, `expo-status-bar` | 1+1 | `nitro-ui-splash-screen` / `-status-bar` + native |
| `expo-constants` | 2 | Native build config / `nitro-device-info` if needed |
| `react-native` | 118 | `nitro-ui-renderer` (`layout`/`style`) |
| `react-native-reanimated` | 25 | `nitro-motion` |
| `react-native-gesture-handler` | 3 | Built-in gesture recognizers |
| `react-native-keyboard-controller` | 9 | Core keyboard handling (verify) |
| `react-native-safe-area-context` | 6 | Core safe areas (verify) |
| `react-native-svg` | 7 | `nitro-ui-svg` |
| `react-native-webview` | 1 | Custom native view (Phase 4.3) |
| `react-native-pdf` | 1 | `nitro-ui-pdf-editor` eval / custom viewer |
| `@react-native-community/datetimepicker` | 2 | Renderer/native date control (Phase 4.4) |
| `uniwind`, `tailwindcss` | 92 `className` files | `nitrowind` or `@nucss/*` (Phase 5) |
| `jotai`, `@tanstack/react-query`, `axios` | 20+20 | Carry over; verify transitive RN imports, globals at import time |

## 7. Open decisions (record before the relevant phase)

1. Background-task strategy (Phase 4.1) — blocks reminders/zakat/backup parity.
2. Styling system: `nitrowind` vs `@nucss/*` (Phase 5 pilot decides).
3. Secure-store upgrade behaviour: migrate tokens silently or re-login
   (Phase 1/6).
4. PDF: `nitro-ui-pdf-editor` coverage for read-only preview (Phase 4.6).
5. Web target: confirm dropping `react-native-web` output is acceptable
   (Phase 5).
6. iOS build ownership: Mac vs macOS CI runner (Phase 7).

## 8. Verification checklist (per flow, from the migration skill)

- [ ] Typecheck clean (`bun run typecheck`).
- [ ] Flow exercised through its ordinary entry on Android (and iOS when a
  Mac is available): screen opens, main action completes with real data,
  back navigation returns correctly.
- [ ] Same action produces the same persisted result / server request as the
  Expo build (compare request, status, and body on failure before changing
  the client).
- [ ] Sheets, gates (server sign-in), deep links, and OS entry points
  (notification tap, capture listener) included — not just tab screens.
- [ ] Report per phase: flows run per platform, evidence, remaining gaps.
  Distinguish working integration from fixture/stub/build-only results.
