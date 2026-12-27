import { execFileSync, spawn } from 'node:child_process'
import os from 'node:os'

// Default the NitroUI dev server to this PC's LAN IPv4 address so the phone
// loads JS/HMR over the same Wi-Fi without Tailscale or adb reverse:
// - Bundler: NITRO_DEV_SERVER_URL sets the advertised URL + port (the
//   server itself binds all interfaces regardless).
// - CLI `a`/`shift+a` Android launch: patched via Bun patchedDependencies
//   (patches/nitro-ui-cli@0.6.0.patch) to pass this URL to the dev host
//   instead of http://localhost:<port>, and to skip `adb reverse`.
// The dev host remembers the URL (lastServerURL), so plain icon launches
// restore it. Override by setting NITRO_DEV_SERVER_URL in your shell, or
// use `bun run start:raw` for upstream localhost defaults.
// LAN IP comes first because loopback is only usable on this PC and Tailscale
// needs the phone on the tailnet; fall back to MagicDNS / hostname only when
// no LAN IPv4 interface is found.
function lanUrl(): string | undefined {
  const skipIface = /tailscale|wsl|vethernet|hyper-v|bluetooth|loopback|virtual|vmware|virtualbox|npcap/i
  const skipAddr = (ip: string) => ip.startsWith('169.254.') || ip.startsWith('127.') || ip.startsWith('100.')
  const candidates: string[] = []
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue
      if (skipIface.test(name) || skipAddr(net.address)) continue
      candidates.push(net.address)
    }
  }
  const privateIp = candidates.find((ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))
  const address = privateIp ?? candidates[0]
  return address !== undefined ? `http://${address}:8081` : undefined
}

function magicDnsUrl(): string | undefined {
  try {
    const status = execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 2000, windowsHide: true })
    const name = JSON.parse(status)?.Self?.DNSName
    if (typeof name === 'string' && name.length > 0) return `http://${name.replace(/\.$/, '')}:8081`
  } catch {
    // Tailscale missing or stopped: fall through to the hostname.
  }
  const host = os.hostname()
  return host.length > 0 ? `http://${host}:8081` : undefined
}

process.env.NITRO_DEV_SERVER_URL ??= lanUrl() ?? magicDnsUrl() ?? 'http://localhost:8081'

// Data server (port 3000) is NOT set via process.env here: the Nitro
// bundler does not inline env vars into the device bundle (verified — its
// define only covers __DEV__/NODE_ENV). A DATA_API_URL in .env is instead
// baked by scripts/gen-env.mjs (--dev, run below) into
// src/local/env.generated.ts, which getServerUrl() reads; empty falls
// back to src/local/data-source.ts's defaults. See the note there.

const devServerUrl = new URL(process.env.NITRO_DEV_SERVER_URL)
const devServerPort = devServerUrl.port.length > 0 ? devServerUrl.port : '8081'

// The Android dev host lists servers under "Nearby" by browsing mDNS for
// `_nitroui._tcp` (nitro-ui-dev DevServerBrowser.kt). The CLI only advertises
// that on macOS (`process.platform === 'darwin'` in nitro-ui-bundler dev.ts),
// so every other platform shows an empty Nearby list and needs adb/USB or a
// one-time intent URL instead. scripts/mdns-dev-advertiser.mjs fills the gap;
// it runs on the same port and exits with the bundler.
const advertise = process.platform !== 'darwin'
const advertiser = advertise
  ? spawn(process.execPath, ['scripts/mdns-dev-advertiser.mjs', '--port', devServerPort], {
      stdio: 'inherit',
      env: process.env,
    })
  : undefined

advertiser?.on('error', (err) => {
  // Discovery is a convenience: a bundler that still serves is better than none.
  console.warn(`mDNS advertiser unavailable: ${err.message}`)
})

// Bake .env into src/local/env.generated.ts (dev mode: DEV_RESET_SECRET
// included) before the bundler serves anything — the bundle's
// process.env is not populated from .env by the bundler itself.
execFileSync(process.execPath, ['scripts/gen-env.mjs', '--dev'], { stdio: 'inherit' })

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
  advertiser?.kill()
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 1)
})
