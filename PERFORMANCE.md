# Performance — NitroUI vs Expo (same-device A/B)

How to measure the significant differences between the NitroUI build
(`com.lumvyr.zakattracker.nitro`, in `nitroui/`) and the Expo build
(`com.lumvyr.zakattracker`, preserved on the `expo-backup` branch) on the
same phone, with the same signed-in server data. Both are side-by-side
packages, so this is a clean comparison on identical hardware.

## Rules for a fair comparison

- **Release builds only.** Debug Nitro loads JS from the dev server, so its
  timings measure the network, not the app.
- Same device, same server reachable (NAS over Tailscale), same account
  signed in on both apps.
- Run in **ABAB order**, 5–10 repetitions, take the **median** — avoids
  thermal/load luck favouring the second run.
- Don't clear app data between runs (that measures first install, not
  startup). `am force-stop` between runs is enough for a cold-ish start.
- Record the build/commit for each APK next to the numbers (template at
  the bottom).

## 1. Cold start (headline metric)

```powershell
# find each app's launch activity once:
adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER com.lumvyr.zakattracker
adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER com.lumvyr.zakattracker.nitro

# repeat 5–10x per app, note TotalTime each run:
adb shell am force-stop com.lumvyr.zakattracker
adb shell am start -W -n com.lumvyr.zakattracker/.MainActivity

adb shell am force-stop com.lumvyr.zakattracker.nitro
adb shell am start -W -n com.lumvyr.zakattracker.nitro/<activity>
```

`TotalTime` is the cold-start figure to compare. Also worth eyeballing
with a stopwatch/video: tap icon → sign-in gate → **Home interactive**
(time-to-first-interactive includes silent sign-in restore + mirror sync,
so keep the server reachable and identical for both).

## 2. Scroll smoothness (where NitroUI should win)

NitroUI renders on the native main thread; Expo/RN renders via the JS
thread. The difference shows in motion — long lists and the Home card
stack at 120 Hz:

```powershell
adb shell dumpsys gfxinfo <pkg> reset       # with the app open
# ...scroll Home / Transactions, drag the card stack, ~10s of flings...
adb shell dumpsys gfxinfo <pkg> framestats  # % janky frames + p90 frame time
```

Compare janky-frame percentage and p90 frame time on the same scroll
workload. Reset between apps.

## 3. Memory footprint

```powershell
adb shell dumpsys meminfo <pkg>   # TOTAL PSS, same screen, after it settles
```

Expo carries Hermes + the RN runtime; NitroUI's native footprint is
typically much lighter. Compare on the same screen (e.g. Home after sync).

## 4. APK size (no device needed)

```powershell
$aapt = Get-ChildItem "$env:LOCALAPPDATA\Android\Sdk\build-tools" -Recurse -Filter aapt2.exe | Sort-Object FullName | Select-Object -Last 1
& $aapt.FullName dump badging releases/preview/preview_v1.0.0.apk | Select-String "package:|native-code"
& $aapt.FullName dump badging releases/nitro-preview/nitro-preview_v1.0.0-4.apk | Select-String "package:|native-code"
Get-Item releases/preview/preview_v1.0.0.apk, releases/nitro-preview/nitro-preview_v1.0.0-4.apk
```

Baseline measured 2026-12-15 (both arm64-only, v1.0.0, target SDK 36):
Expo preview **59.6 MB** vs Nitro preview **39.8 MB** (~33% smaller).
Re-measure after any build change; check `native-code` matches before
comparing sizes.

## Historical data points (indicative only)

From `nitroui/MIGRATION_PLAN.md` logs — emulator/SwiftShader numbers are
not comparable to device numbers:

- Pixel_9_API_35 emulator (Nitro): debug cold start 5661 ms, release 3598 ms.
- First wireless install on the Poco F7 (Nitro, pre-label build): ~685 ms
  cold start reported at install time.

No Expo cold-start measurement on the same device is recorded yet — that's
the gap this file's protocol is for.

## Results log

Fill in per run; keep the raw `TotalTime` list, not just the median.

| Date | Device | Expo build | Nitro build | Metric | Expo | Nitro | Notes |
| ---- | ------ | ---------- | ----------- | ------ | ---- | ----- | ----- |
|      |        |            |             | Cold start TotalTime (median of N) | | | |
|      |        |            |             | Scroll jank % / p90 frame (gfxinfo) | | | |
|      |        |            |             | Memory TOTAL PSS (Home, settled) | | | |
|      |        |            |             | APK size | 59.6 MB (2026-12-15) | 39.8 MB (2026-12-15) | both arm64-only |

## Caveats

- Server latency contaminates time-to-interactive if the NAS/Tailscale
  path differs between runs — keep everything else identical, or measure
  cold start to first frame (`am start -W`) which is mostly local.
- First launch after install includes JIT/cache warming and differs from
  steady-state; force-stop runs reuse warmed caches — that's the
  comparison that matters day-to-day.
- Thermal throttling after repeated launches can skew later runs; ABAB
  ordering + medians handle most of it.
