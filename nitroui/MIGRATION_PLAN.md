# NitroUI migration plan — Finance Notifier (Zakat Tracker)

Status: **migration in progress — all feature items landed; verified on emulator (debug + release); remaining: signed-in walkthrough, Phase 6 upgrade test, iOS first build.**
Last updated: 2026-12-13.

Progress log (2026-12-13, do-everything round — 12 parallel agents):

- Write flows completed: Zakat pay + start-haul (note: service has no
  amount/note column — paid date only is persisted); commitment pay-now
  sheet + LiabilityDetail pay/set-total/edit; reminder CRUD sheet
  (create/edit/delete + notification resync); Tax cap editing + LHDN
  check/apply; Reports day/week/month period switcher; Goals move
  (within-folder) + folder collapse; AssetDetail edit-account +
  allocation CRUD + move-money; BackupScreen server-backup
  download/share (Android share sends URI as text — nitro-ui-share has
  no file API); Vault edit sheet + delete + image preview.
- `Modules/WebView` (WKWebView / android.webkit.WebView native view) +
  Vault HTML preview; `Modules/ColorPicker` (Android RGB SeekBar dialog,
  iOS UIColorPicker) wired into ThemeCustom swatches.
- Goal target date + vault expiry now use native DateField; Home gains
  hide-amounts eye toggle (instant mask, PrivacySync persists);
  ThemeVeil mounted in App.tsx bound to nitro-motion `veilOpacity`;
  Android hardware back forwarded through the sheet back-interceptor
  registry via Stack `onAndroidBackPress`.
- `AppText` themed-Text wrapper created (fontWeight -> bundled face);
  silver sheet/modal texts converted. Android tab icons wired per
  destination.
- CI: `.github/workflows/nitroui-android.yml` (Ubuntu, JDK 17, SDK 36 +
  NDK 29, frozen install, prepare, typecheck, release build, artifact
  upload; production signing via secrets documented, debug-signed
  today). YAML validated.
- Verified: typecheck clean; Android debug APK builds with 24 modules
  incl. WebView/ColorPicker/DatePicker/LegacySecureStore Kotlin.
  Known remaining gaps: nitrowind CSS-variable sync still no-op
  (JS palette is the live theming path); sheet back at stack root
  swallows Back (goBack no-op) instead of exiting; moveGoal is
  within-folder (mobile sheet moves globally); Zakat pay amount is
  collected but not persisted (no backend column); iOS ColorPicker
  has no true cancel (Done resolves current color). Signed-in
  walkthrough + Phase 6 upgrade test + iOS first build still pending
  (need account/signing/Mac respectively).
- **Signed Nitro preview APK delivered:** package
  `com.lumvyr.zakattracker.nitro` (side-by-side with Expo preview
  `com.lumvyr.zakattracker`), signed with the Expo preview EAS keystore
  (SHA-1 `51:84:6B:…:65:1B` verified via apksigner) through
  `android/signing.properties` (gitignored; forward-slash storeFile).
  Artifact: `releases/nitro/preview-nitro_v1.0.0.apk` (76 MB) —
  launches standalone on emulator (cold start ~2.8–3.6s), gate renders,
  no renderer errors. Google Sign-In needs a console client for the
  `.nitro` package + that SHA-1 before it works in this build.
  Windows release builds need a short-path copy (`D:\n`) with the
  renderer hoisted to `node_modules/nitro-ui-renderer` (real dir +
  replicated junctions) + direct gradlew invocation; CI on Linux
  avoids all of it. The label-fixed rebuild (app name
  "Zakat Tracker (Nitro)", `default_web_client_id` added) built and
  was signature-verified; first wireless install on the user's phone
  succeeded earlier (685ms cold start) for the pre-label build.

Progress log (2026-12-13, completion round):

- `Modules/LegacySecureStore` implemented: Android reads expo-secure-store
  15 format (prefs "SecureStore", AES-GCM ciphertext‖tag, alias candidates
  for version drift) and iOS reads Keychain service `app:no-auth`;
  `secure-store.ts` migrates read-through (nitro write before legacy
  delete; deleteItem also purges legacy so sign-out can't resurrect).
  Device upgrade test still pending (needs Expo install with same
  applicationId/signing — Android now matches; signing key differs).
- `Modules/DatePicker` implemented (Android DatePickerDialog, iOS
  UIDatePicker action sheet) + `DateField` component; swapped into
  transaction, liability, and vault-expiry sheets.
- ThemeCustom screen (hex customization + preview + apply/persist) and
  SplashScreen component created; App.tsx gates navigator on
  startupReady + 1100ms splash beat. ThemeScreen Custom row now pushes
  ThemeCustom; deep-link `theme-custom` pushes it too.
- BackupScreen completed: restore flow (confirm modal, encrypted-backup
  recovery-key sheet), encryption toggle, recovery-key view/copy/import.
  VaultScreen: edit-document sheet (name/folder/note/expiry) + delete
  with confirm + image preview via ImageLoader bytes. AssetSheet gained
  gold weight/live-price, quantity/unit, cost basis, zakatable/is-mine;
  GoalSheet gained the 12-glyph icon picker; GoalsScreen gained
  Complete/Reopen actions.
- Android production identifiers: applicationId/namespace ->
  `com.lumvyr.zakattracker`, versionName 1.0.0 (release still signed
  with debug keystore — production upload key must be generated by user).
- iOS: BackgroundTasks collision fixed by renaming the module to
  `NitroBackgroundTasks` across nitro.json (apple + android namespaces),
  Package.swift (name + bridgeSources — prepare does NOT regenerate it),
  Kotlin package, and AppDelegate import. Android debug build passes
  with the rename; iOS verification still needs a Mac.
- Tab icons: per-destination SVGs generated (`tab-<id>.svg`), wired in
  App.tsx (Android), More uses tab-more.svg. Hero amounts use
  fontDisplay.
- Verified: typecheck clean; Android debug APK builds as
  `com.lumvyr.zakattracker` (22 modules). **Release APK builds and
  launches standalone** (bundled JS, no dev server): built from a
  short-path copy at `D:\nui` because the real checkout path
  (`D:\coding\finance-notifier\nitroui\...\.bun\nitro-ui-renderer@0.6.0+<hash>\...`)
  exceeds ninja's 260-char Stat limit in RelWithDebInfo C++. CI should
  use a short path or a Linux runner. Release cold start on the
  Pixel_9_API_35 emulator: TotalTime 3598ms (debug was 5661ms;
  emulator/SwiftShader numbers are indicative only). Release APK
  (75 MB, debug-signed) at `android/app/build/outputs/apk/release/`.
  Behind-gate screens still await a signed-in session to verify;
  iOS still not built (needs a Mac; BackgroundTasks rename applied,
  first-build verification pending there).
- **Signed Nitro preview APK delivered:** package
  `com.lumvyr.zakattracker.nitro` (side-by-side with Expo preview
  `com.lumvyr.zakattracker`), signed with the Expo preview EAS keystore
  (SHA-1 `51:84:6B:…:65:1B` verified via apksigner) through
  `android/signing.properties` (gitignored; forward-slash storeFile).
  Artifact: `releases/nitro/preview-nitro_v1.0.0.apk` (76 MB) —
  launches standalone on emulator (cold start ~2.8–3.6s), gate renders,
  no renderer errors. Google Sign-In needs a console client for the
  `.nitro` package + that SHA-1 before it works in this build.
  Windows release builds need the short-path copy (`D:\nui`) + subst
  `X:` config rewrite + direct gradlew invocation (documented
  workaround); CI on Linux avoids all of it.

Progress log (2026-12-13, parallel-completion round):

- DeepLinks module + `src/platform/deep-links.ts` (initial URL + warm
  listener; `parseDeepLink` maps mobile hrefs -> destination ids,
  `asset/<id>`/`liability/<id>` -> detail routes). Android: VIEW
  intent-filter (both schemes) + MainActivity `onNewIntent` forwarder
  (NitroActivity has no SDK hook — module compensates). iOS: AppDelegate
  + scene-delegate URL forwarding. App.tsx handles cold + warm links
  imperatively; `theme-custom` links land on Theme (no route yet).
- DockSettings screen (pick-order selection, exactly-3 save via
  `setDockSlots` + atom) wired: More row enabled, `DockSettings` pushed
  route. QuickAdd centre "+" floating button above the native tab bar
  (shows on tab screens only).
- TransactionSheet completed: receipts attach (library/camera/PDF file
  picker via DocumentPicker) with mobile's draft-on-attach flow, inline
  preview (ImageLoader bytes / PdfViewer for PDFs), delete with confirm;
  liability "counts toward" linking via `applyLiabilityMatch` /
  `undoLiabilityMatch`.
- SilverIcon: full glyph set generated — 109 Ionicons names in
  `src/components/silver/icon-paths.ts` (from ionicons@7 SVGs), rendered
  via SvgXml `tintColor`. Fonts retrofitted onto silver primitives +
  screen titles/headers (30 sites); body text rollout remains TODO.
- iOS audit fixes: bundle ID -> `com.lumvyr.zakattracker`, Info.plist
  usage strings + URL schemes + display name, `Notifications.install()`
  + SceneDelegate launch-tap wiring (was missing entirely).
  `BackgroundTasks` Swift module-name collision remains **blocked-on-Mac**
  (recommended fix: rename `apple.moduleName` to `NitroBackgroundTasks`
  in its nitro.json + prepare — see MIGRATION_PLAN Mac checklist).
- **Device verification (Pixel_9_API_35 emulator, debug APK + dev
  server):** app launches; sign-in gate renders (Veins + HeroCard);
  notifications permission flow works (granted); SQLite created at
  `files/SQLite/finance-notifier.db` with WAL sidecars (expo-compatible
  path confirmed); WorkManager background workers ran SUCCESS at
  startup; DeepLinks/AppLifecycle/Networking hybrids created;
  warm `zakattracker://zakat` intent delivered to running instance
  without crash. Only warnings: FirebaseApp init (FCM deps without
  google-services config — expected, push unused) and signed-out
  capture-sync `ServerApiError: Not signed in` (expected offline).
  Behind-gate screens (Home/Transactions/etc.) not yet visually
  verified — blocked on Google sign-in in emulator; iOS still not built.

Progress log (2026-12-13, forms + lifecycle round):

- `Modules/AppLifecycle` implemented (ProcessLifecycleOwner on Android,
  UIApplication notifications on iOS, static HybridObject with
  `getState` + `addOnStateChangeListener`); `src/platform/app-state.ts`
  wrapper. Consumers wired: backup-foreground-sync (backup on
  background, drain on active), capture-sync + server-mirror-sync +
  offline-banner foreground re-kicks, and react-query `focusManager` in
  App.tsx. The `TODO(nitroui-lifecycle)` stubs are gone.
- Forms wired into screens via SheetHost overlays: TransactionSheet
  (type/category/amount/accounts/transfers/tax-relief/repeat toggle,
  delete) + QuickAdd (transaction mode) on TransactionsScreen (add +
  row-tap edit); AssetSheet, LiabilitySheet, GoalSheet (source
  multi-select) with "+" entries on Home/Commitments/Goals and
  detail-navigation row taps. Dates are validated YYYY-MM-DD text inputs
  (native date picker still pending — known gap in all sheets).
- Tab bar is dock-driven: Tab.Navigator remounts keyed by
  `dockSlotsAtom` registering only pinned twins + More; MoreScreen rows
  now navigate via `useDestinationNav().open(id)`. DockSettings screen
  still pending (More row disabled).
- Verified: typecheck clean; Android debug APK builds with 19 app
  modules (one flaky Kotlin-daemon failure under `subst` cleared on
  retry — known Windows/subst incremental-cache issue). 189 TS/TSX files.
  Still no device test; iOS not built.

Progress log (2026-12-12, startup/native round):

- Startup wiring (`src/components/syncs/`, `src/components/server-auth/`):
  ZakatReminderSync, PaymentReminderSync, StateNisabSync, PrivacySync,
  TransactionCaptureSync, ServerMirrorSync, OfflineBanner (simplified),
  ServerSignInGate + sign-in form (Google via platform wrapper) all ported
  and mounted in App.tsx in mobile order; needsSignIn gate + session
  subscriptions wired. **No AppState/lifecycle API exists in NitroUI** —
  foreground-triggered behaviors (backup-on-background, capture re-kick,
  react-query focus refetch) are documented TODO stubs
  (`TODO(nitroui-lifecycle)`); mount/session/live triggers retained.
- Sheets/modals foundation: `silver/sheet.tsx` + `sheet-host.tsx` ported as
  in-screen overlays (drag-to-dismiss >110pt or >900pt/s, keyboard-inset
  padding) rather than native modal presentation (API parity preserved;
  `useSheetDrag` returns `{gesture, sheetRef}`). `components/modal/`:
  ErrorModal, ConfirmDeleteModal, useErrorModal. Call-site wiring in
  screens is a later step; modals must mount as full-screen siblings
  AFTER SheetHost (overlay paint order).
- `Modules/DocumentPicker` implemented (SAF OpenDocument on Android with
  copy-to-cache, UIDocumentPicker on iOS with security-scoped copy;
  `src/platform/document-picker.ts` expo-shaped wrapper). VaultScreen now
  has a working Add-document flow (pick -> bytes -> addVaultDocument).
  Native code unverified on device; iOS `NullType` construction is a
  flagged first-build risk.
- `Modules/PdfViewer` implemented as a real native VIEW (PDFKit PDFView
  on iOS; RecyclerView + PdfRenderer pages on Android; `registerView`
  host `PdfViewer`). VaultScreen shows PDF previews (bytes staged to a
  cache file first). One Kotlin compile error fixed during integration
  (adapter generic qualification). Android build passes; iOS unverified
  (SwiftPM sibling-path risk noted by implementing agent).
- Fonts: PlusJakartaSans 400/500/600/700 + Sora 600SemiBold copied to
  `src/assets/fonts/`, exported from `src/theme/fonts.ts`; applied to
  VaultScreen title as proof. App-wide Text retrofit is incremental.
- Verified: typecheck clean; Android debug APK builds with 18 app
  modules. 182 TS/TSX files, 3 custom modules + PdfViewer view.
  Still no device test; iOS not built.

Progress log (2026-12-12, screens round):

- All pushed destinations now render real screens: Goals (folder-grouped
  progress rows), Commitments (debts/commitments sections, tap ->
  LiabilityDetail), Reminders (pause/resume wired + notification resync),
  Reports (month stepper, income/expense slices, 6-month history),
  Vault (folder-grouped metadata list + in-screen detail panel; preview/
  picker pending custom modules), Tax (year stepper, relief vs caps,
  LHDN sync state), Theme (apply+persist via jotai atoms +
  ui-settings-service; custom editor pending), Backup (Drive connect,
  backupNow, auto-backup toggle, read-only backup list; restore pending
  confirm modal), AssetDetail (allocations + history + delete),
  LiabilityDetail (details + delete). App.tsx wires theme load +
  `palette` application and remounts the tree on theme change
  (`key={themeKey}`), mirroring mobile `_layout`.
- Known deliberate simplifications: Vault has no preview/add (document
  picker + PDF/WebView modules not built yet); several create/edit sheets
  are TODO; net worth on Home omits liabilities subtraction (mobile
  subtracts debt — no service export yet); icons fall back to placeholders
  for unmapped SilverIcon names; no custom fonts loaded yet.
- Verified: `bun run typecheck` clean; Android debug APK builds.
  163 TS/TSX files, 14 screens. Still not device-tested; iOS not built.

Progress log (2026-12-12, second multi-agent round):

- `Modules/BackgroundTasks` implemented (static HybridObject:
  schedulePeriodic/cancelPeriodic/isScheduled/consumePending/hasPending).
  Android: WorkManager periodic worker sets a SharedPreferences pending
  flag; iOS: BGAppRefreshTask + UserDefaults flag, registration in
  AppDelegate, identifiers/UIBackgroundModes in Info.plist. **Design
  caveat:** NitroUI has no headless JS, so pending work drains on next
  foreground launch via `drainPendingBackgroundTasks()` (wired in App.tsx
  alongside the three `register*BackgroundTask()` calls). Services ported
  with import-only changes; intervals 720/720/360 min preserved.
  Android WorkManager initializer merged into the app manifest.
  ⚠️ iOS risk to check on first Mac build: local Swift module and Apple's
  framework are both named `BackgroundTasks` (`internal import` ambiguity).
- Navigation wired: `src/hooks/use-destination-nav.ts` (same
  `{home, open, back}` API as Expo, driven by a module-level
  `navigationRef`; imperative variants for services), App.tsx is now
  Root stack (Tabs = Home/Activity/More + pushed twins for all 11
  destinations + AssetDetail/LiabilityDetail) — ZakatPushed renders the
  real ZakatScreen, other pushed twins are placeholders. Nav stubs in
  `services/asset.ts`/`liability.ts` removed (delete now pops). Deep
  links (`zakattracker://`) NOT wired: NavigationContainer has no
  `linking` prop (TODO in App.tsx).
- Silver primitives ported (`src/components/silver/`, 22 files): plate,
  screen-frame, switch-row (real Views + animated thumb), icon-button
  (+ new `silver-icon.tsx` over nitro-ui-svg; unmapped names render a
  placeholder circle), money-input (cents-first rebuilt on uncontrolled
  TextInput callbacks, verified against mobile semantics), rolling-figure
  simplified to a single Text, seal/spine simplified static, veins via
  SvgXml, buttons/skeleton/fields. Skipped: dock, quick-add, sheet/host,
  color-picker, measure (measured-geometry/gesture/overlay work).
  Renderer has NO accessibility props — dropped everywhere (noted).
- Screens: HomeScreen now real (net-worth header + accounts List from
  `getAllAssets()`, smoke diagnostics preserved as footer); ZakatScreen
  created (total due, nisab banner, per-category status/dates/amounts,
  read-only). Both await device verification for data correctness.
- Verified: `bun run typecheck` clean; Android debug APK builds with all
  16 modules incl. BackgroundTasks + WorkManager. 153 TS/TSX files.
  Still not device-tested; iOS not built.

Progress log (2026-12-12, multi-agent round):

- Packages added: `nitrowind`, `nitro-motion`, `nitro-ui-svg`,
  `nitro-ui-image-picker`, `nitro-google-signin` (with a Bun `overrides` pin
  aligning its `nitro-core` to the SDK's nightly.137). `@nucss/*` NOT
  installed (install timed out; nitrowind is the chosen styling path).
  Prepare resolves 15 app modules.
- Services completed (`src/services/`, 26 files): backup (file-system calls
  awaited; Drive download buffered in memory for now), google-drive-client,
  server-auth over new `src/platform/google-signin.ts` wrapper
  (RN-shaped API over nitro-google-signin), server-export/import, vault,
  receipt, goal/liability/recurring/state-location/tax-relief/transaction/
  zakat DTO services. `asset.ts`/`liability.ts` keep a no-op nav stub
  (`TODO(nitroui-nav)`) until UI navigation is wired. Background-task
  services remain unported (Phase 4 custom module).
- State/constants/hooks ported: `src/state/*` (jotai atoms, parity-verified
  against Expo callers), `constants/motion.ts` (nitro-ui-haptics +
  nitro-motion cubicBezier easings, numeric values verified),
  `constants/theme.ts` (Platform from nitro-ui-core), rewritten
  `constants/theme-transition.ts` (nitro-motion MotionValue; the ThemeVeil
  component still needs its UI-phase port to bind to `veilOpacity`),
  `hooks/use-color-scheme.ts` (renderer hook), `use-format-rm`,
  `use-theme-color`. `use-destination-nav` skipped (navigation phase).
- UI pilot: `src/App.tsx` now wires jotai default store + NavigationContainer
  + bottom tabs (Home = Phase-1 smoke, Activity = new
  `src/screens/TransactionsScreen.tsx` using native `List` over
  `getAllTransactions()`, More = inert destinations list). Pilot findings:
  Text children must be strings; no pending-capture count query exists in
  the data layer; List-bound rows read `palette` at bind time (theme change
  needs rebind/remount).
- Verified: `bun run typecheck` clean project-wide; Android debug APK
  builds with all 15 modules. Still not device-tested; iOS not built.
  125 TS/TSX files under `src/`.

Progress log (2026-12-12, later):

- Phase 3 (platform packages): `nitro-ui-notifications`, `nitro-ui-file-system`,
  `nitro-ui-location`, `nitro-ui-share`, `nitro-ui-clipboard`,
  `nitro-ui-haptics`, `nitro-ui-permissions`, `aes-js` (+ `@types/aes-js`)
  installed; prepare resolves 12 app modules. Expo-shaped adapters in
  `src/platform/`: `crypto.ts` (randomUUID/getRandomBytesAsync),
  `constants.ts` (expoConfig subset), `location.ts` (Accuracy mapping),
  `notifications.ts` (handler/permissions/channel/schedule incl. null and
  channel-only triggers -> immediate display), `file-system.ts`
  (File/Directory/Paths over nitro-ui-file-system; note: async, unlike
  Expo's sync classes — ported call sites await).
- Data layer ported: all of `src/interface/` (11), `src/local/` (44 +
  `remote/` 15), `src/constants/` (palette/themes/color-utils/destinations —
  `syncCssVariables` is a no-op until the Phase 5 styling decision; JS
  palette via `applyPalette` is live), `src/components/transactions/period.ts`,
  and notification/encryption/capture services in `src/services/` (8).
  Import rewrites: expo-sqlite -> sqlite-adapter, expo-secure-store ->
  secure-store, expo-crypto/constants/notifications/location/file-system ->
  `src/platform/*`, react-native Platform -> nitro-ui-core, transaction
  capture -> `@/transaction-capture`. `dev-seed.ts` manual BEGIN converted
  to a transaction callback; `remote/offline.ts` stamp file made async.
  Not yet ported: backup/Drive/vault/receipt services (file-system +
  background tasks), server-auth/export/import, all UI components/screens.
- Verified: `bun run typecheck` passes over the ported tree; Android debug
  APK builds with all 12 modules (`bun run android --build-only` via the
  `subst N:` short path; one flaky Kotlin-daemon incremental-cache failure
  cleared on retry). Still **not device-tested**; iOS not built (needs a
  Mac). `tsconfig.json` adds `@/* -> ./src/*`, DOM lib, and disables
  `verbatimModuleSyntax` (Expo code relies on mixed type/value imports).

Progress log (2026-12-12):

- Phase 1 (storage): `nitro-sqlite@11.0.0-alpha.2` (exact), `nitro-keychain@0.1.0`,
  `jotai`, `@tanstack/react-query` installed; `src/local/sqlite-adapter.ts`
  (expo-sqlite facade: statement splitter, BLOB conversion, queue,
  `withExclusiveTransactionAsync`), `src/local/db.ts` ported (schema +
  migrations unchanged; the one manual BEGIN/COMMIT site now uses a
  transaction callback), `src/local/secure-store.ts` +
  `src/local/server-session.ts` ported. Starter Home screen carries a smoke
  caller (db open + table list + session + capture queue length).
- Phase 2 (transaction capture): local Nitro module `Modules/TransactionCapture`
  implemented (Android listener/store/log/receiver reused; iOS queue +
  `LogCardPaymentIntent.swift` in the app target; service/receiver merged into
  `android/app/src/main/AndroidManifest.xml`). TS wrapper at
  `src/transaction-capture/index.ts` with the Expo module's public shape.
- Verified: `bun run nitro-ui prepare` and `bun run typecheck` pass; Android
  debug APK builds (`bun run android --build-only`). **Not yet device-tested**
  (no emulator/device attached during the build) and iOS is not built (needs a
  Mac). Legacy secure-store migration (Phase 6) is TODO in `secure-store.ts`.
- Windows build note: building from `D:\coding\finance-notifier\nitroui\`
  fails in C++ with "Filename longer than 260 characters" (Bun's `.bun`
  store paths). Workaround used: `subst N: D:\coding\finance-notifier\nitroui`,
  build from `N:\`, then `subst N: /D`. CI runners should build from a short
  path or on a non-Windows host.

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
