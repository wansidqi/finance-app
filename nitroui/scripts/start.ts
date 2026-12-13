import { spawn } from 'node:child_process'

// Default the NitroUI dev server to this PC's Tailscale MagicDNS name so
// the phone loads JS/HMR over the tailnet and wireless debugging (adb)
// can stay off day-to-day:
// - Bundler: NITRO_DEV_SERVER_URL sets the advertised URL + port (the
//   server itself binds all interfaces regardless).
// - CLI `a`/`shift+a` Android launch: patched via Bun patchedDependencies
//   (patches/nitro-ui-cli@0.6.0.patch) to pass this URL to the dev host
//   instead of http://localhost:<port>, and to skip `adb reverse`.
// The dev host remembers the URL (lastServerURL), so plain icon launches
// restore it. Override by setting NITRO_DEV_SERVER_URL in your shell, or
// use `bun run start:raw` for upstream localhost defaults.
// NOTE: this name is this PC's tailnet node — if the PC is renamed in
// Tailscale, update it here (the 100.108.210.22 address also works).
process.env.NITRO_DEV_SERVER_URL ??= 'http://rog.tail17f198.ts.net:8081'

// Data server (port 3000) is NOT set here: the Nitro bundler does not
// inline EXPO_PUBLIC_* env vars into the device bundle (verified — its
// define only covers __DEV__/NODE_ENV), so baking via env has no effect
// on device. The NAS-vs-rog default lives in src/local/data-source.ts
// (getServerUrl fallback). See the note there.

const child = spawn('nitro-ui', ['start'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: process.env,
})

child.on('error', (err) => {
  console.error(`Failed to start nitro-ui: ${err.message}`)
  process.exit(1)
})

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 1)
})
