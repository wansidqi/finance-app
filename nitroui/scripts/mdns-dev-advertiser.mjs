#!/usr/bin/env node
// Publishes the NitroUI dev server over mDNS so the Android dev client lists it
// under "Nearby" — the NitroUI CLI only does this on macOS
// (nitro-ui-bundler/src/dev.ts: `process.platform === 'darwin' ? dns-sd … : undefined`).
//
//   node scripts/mdns-dev-advertiser.mjs [--port 8081] [--instance huawei-laptop] [--address 192.168.0.50]
//   node scripts/mdns-dev-advertiser.mjs --query            # self-test: ask ourselves
//
// What it answers, which is what DevServerBrowser.kt resolves:
//   PTR  _nitroui._tcp.local          -> <instance>._nitroui._tcp.local
//   SRV  <instance>._nitroui._tcp.local -> <host>.local:<port>
//   TXT  <instance>._nitroui._tcp.local -> (one empty string)
//   A    <host>.local                 -> <address>
// Android turns that A record into `http://<address>:<port>`, so the phone must be
// on the same link-local network — mDNS does not route across subnets/tailnet.
//
// No dependencies: the DNS wire format below is the minimum DNS-SD needs, using
// node:dgram. Linux/macOS work too for testing; Windows needs the multicast
// socket to bind alongside Chrome/adb/Copilot, hence reuseAddr.

import dgram from 'node:dgram'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const SERVICE = '_nitroui._tcp.local'
const ENUM_SERVICE = '_services._dns-sd._udp.local'
const MDNS_GROUP = '224.0.0.251'
const MDNS_PORT = 5353

// --- arguments ----------------------------------------------------------------

const args = process.argv.slice(2)
const optional = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}

const verbose = args.includes('--verbose')
const queryOnly = args.includes('--query')
const port = Number(optional('port', '8081'))
const instance = optional('instance', defaultInstance())
const host = optional('host', `${instance}.local`)

/** This machine's Tailscale MagicDNS label when available (e.g. huawei-laptop), else the OS name. */
function defaultInstance() {
  const candidates = ['tailscale', `${process.env.ProgramFiles ?? 'C:\\Program Files'}\\Tailscale\\tailscale.exe`]
  for (const candidate of candidates) {
    try {
      const out = execFileSync(candidate, ['status', '--json'], { encoding: 'utf8', timeout: 2000, windowsHide: true })
      const dnsName = JSON.parse(out)?.Self?.DNSName
      if (typeof dnsName === 'string' && dnsName.length > 0) return dnsName.replace(/\.$/, '').split('.')[0].toLowerCase()
    } catch {
      // Tailscale not installed/running at this path: try the next one.
    }
  }
  return os.hostname().split('.')[0].toLowerCase()
}

/** The LAN address the phone should dial: first real IPv4, Tailscale/WSL/Hyper-V excluded. */
function lanAddress() {
  const skipIface = /tailscale|wsl|vethernet|hyper-v|bluetooth|loopback|virtual|vmware|virtualbox|npcap/i
  const skipAddr = (ip) => ip.startsWith('169.254.') || ip.startsWith('127.') || ip.startsWith('100.') // 100.x = CGNAT/tailnet
  const candidates = []
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue
      if (skipIface.test(name) || skipAddr(net.address)) continue
      candidates.push({ name, address: net.address, private: /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(net.address) })
    }
  }
  const chosen = candidates.find((c) => c.private) ?? candidates[0]
  if (chosen === undefined) throw new Error('No LAN IPv4 address found — pass --address.')
  if (verbose) console.log(`  interface ${chosen.name} (${chosen.address})`)
  return chosen.address
}

const addressArg = optional('address', null)
const address = addressArg ?? lanAddress()

// --- DNS wire format ----------------------------------------------------------

/** Encodes a dotted name as length-prefixed labels. */
function encodeName(name) {
  const labels = name.split('.').filter((label) => label.length > 0)
  const parts = []
  for (const label of labels) {
    const bytes = Buffer.from(label, 'utf8')
    if (bytes.length > 63) throw new Error(`Label longer than 63 bytes: ${label}`)
    parts.push(Buffer.from([bytes.length]), bytes)
  }
  parts.push(Buffer.from([0]))
  return Buffer.concat(parts)
}

/** Decodes a name, following compression pointers. Returns the offset after it. */
function decodeName(buffer, offset) {
  const labels = []
  let cursor = offset
  let after = null
  let jumps = 0
  for (;;) {
    const length = buffer[cursor]
    if (length === undefined) throw new Error('Truncated name')
    if ((length & 0xc0) === 0xc0) {
      const pointer = ((length & 0x3f) << 8) | buffer[cursor + 1]
      if (after === null) after = cursor + 2
      if (++jumps > 8) throw new Error('Compression loop')
      cursor = pointer
      continue
    }
    if (length === 0) {
      cursor += 1
      break
    }
    labels.push(buffer.subarray(cursor + 1, cursor + 1 + length).toString('utf8'))
    cursor += 1 + length
  }
  return { name: labels.join('.'), next: after ?? cursor }
}

const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33, ANY: 255 }

/** Encodes one resource record. `flush` sets the cache-flush bit on unique records. */
function encodeRecord(record, ttl) {
  const rdata = record.rdata
  const header = Buffer.alloc(10)
  header.writeUInt16BE(record.type, 0)
  header.writeUInt16BE(record.unique ? 0x8001 : 0x0001, 2)
  header.writeUInt32BE(ttl, 4)
  header.writeUInt16BE(rdata.length, 8)
  return Buffer.concat([encodeName(record.name), header, rdata])
}

function buildResponse(answers, additionals, ttl, flags = 0x8400) {
  const header = Buffer.alloc(12)
  header.writeUInt16BE(0, 0) // mDNS responses use ID 0
  header.writeUInt16BE(flags, 2) // QR + authoritative answer
  header.writeUInt16BE(0, 4) // no questions in a response
  header.writeUInt16BE(answers.length, 6)
  header.writeUInt16BE(0, 8)
  header.writeUInt16BE(additionals.length, 10)
  return Buffer.concat([header, ...answers.map((r) => encodeRecord(r, ttl)), ...additionals.map((r) => encodeRecord(r, ttl))])
}

// --- our records ----------------------------------------------------------------

const instanceName = `${instance}.${SERVICE}`
const ipBytes = Buffer.from(address.split('.').map(Number))

const records = () => [
  {
    // PTR is shared, so no cache-flush bit.
    name: SERVICE,
    type: TYPE.PTR,
    unique: false,
    rdata: encodeName(instanceName),
  },
  {
    name: instanceName,
    type: TYPE.SRV,
    unique: true,
    // priority 0, weight 0, then the port.
    rdata: Buffer.concat([Buffer.from([0, 0, 0, 0, (port >> 8) & 0xff, port & 0xff]), encodeName(host)]),
  },
  {
    name: instanceName,
    type: TYPE.TXT,
    unique: true,
    // One empty string: RFC 6763 requires at least one, and we advertise no keys.
    rdata: Buffer.from([0]),
  },
  { name: host, type: TYPE.A, unique: true, rdata: ipBytes },
  {
    // Lets browsers enumerate which service types exist (NsdManager does this).
    name: ENUM_SERVICE,
    type: TYPE.PTR,
    unique: false,
    rdata: encodeName(SERVICE),
  },
]

/** Records that answer one question, in DNS-SD's PTR -> SRV/TXT/A shape. */
function answerFor(question) {
  const wanted = question.name.toLowerCase().replace(/\.$/, '')
  const all = records()
  const matches = all.filter((r) => r.name.toLowerCase() === wanted && (question.type === TYPE.ANY || r.type === question.type))
  if (matches.length === 0) return null
  const answers = matches
  const additionals = all.filter((r) => !answers.includes(r))
  return { answers, additionals }
}

function parseQuestions(buffer) {
  const qdCount = buffer.readUInt16BE(4)
  const questions = []
  let offset = 12
  for (let i = 0; i < qdCount; i += 1) {
    const { name, next } = decodeName(buffer, offset)
    const type = buffer.readUInt16BE(next)
    questions.push({ name, type })
    offset = next + 4
  }
  return questions
}

// --- sockets ------------------------------------------------------------------

const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
let announced = 0
let timer = null

socket.on('error', (error) => {
  console.error(`mDNS socket error: ${error.message}`)
  if (/EADDRINUSE/.test(error.message)) {
    console.error('Another process holds 5353 and refused SO_REUSEADDR. Close Chrome/Copilot and retry.')
  }
  process.exit(1)
})

socket.on('message', (message, remote) => {
  if (message.length < 12) return
  const flags = message.readUInt16BE(2)
  if ((flags & 0x8000) !== 0) return // a response (including our own announcements), not a question

  const questions = parseQuestions(message)
  const answers = []
  const additionals = []
  for (const question of questions) {
    const found = answerFor(question)
    if (found === null) continue
    answers.push(...found.answers)
    additionals.push(...found.additionals)
  }
  if (answers.length === 0) return

  const unique = (list) => [...new Set(list)]
  const payload = buildResponse(unique(answers), unique(additionals), 120)
  if (verbose) console.log(`  query ${questions.map((q) => `${q.name}/${q.type}`).join(', ')} -> ${unique(answers).length} answers`)
  // Unicast replies go only to the asker; multicast ones follow RFC 6762 (source port 5353).
  socket.send(payload, remote.port, remote.address)
})

function announce(ttl = 120) {
  const all = records()
  const payload = buildResponse(all, [], ttl)
  socket.send(payload, MDNS_PORT, MDNS_GROUP, (error) => {
    if (error) console.error(`announce failed: ${error.message}`)
  })
}

function start() {
  socket.bind(MDNS_PORT, () => {
    socket.addMembership(MDNS_GROUP, address)
    socket.setMulticastTTL(255)
    socket.setMulticastLoopback(true)
    console.log(`Advertised  ${instance}  ->  http://${address}:${port}`)
    console.log(`  service   ${SERVICE}`)
    console.log(`  host      ${host} (${address})`)
    // Three unsolicited announcements, then refresh before the 120 s TTL expires.
    announce()
    setTimeout(() => announce(), 1000)
    setTimeout(() => announce(), 2000)
    timer = setInterval(() => announce(), 60_000)
    announced += 1
  })
}

function stop() {
  if (timer !== null) clearInterval(timer)
  // TTL 0 = goodbye, so phones drop the row immediately instead of waiting out the TTL.
  try { announce(0) } catch {}
  socket.close()
  console.log('Stopped advertising.')
}

if (queryOnly) {
  // Self-test: ask the responder we just started (or anyone else on the link).
  const asker = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  const question = Buffer.concat([
    (() => { const h = Buffer.alloc(12); h.writeUInt16BE(1, 4); return h })(),
    encodeName(SERVICE),
    Buffer.from([0, TYPE.PTR]),
    Buffer.from([0, 1]),
  ])
  asker.on('message', (message) => {
    try {
      const answers = message.readUInt16BE(6)
      const additionals = message.readUInt16BE(10)
      let offset = 12
      const describe = (count) => {
        const out = []
        for (let i = 0; i < count; i += 1) {
          const { name, next } = decodeName(message, offset)
          const type = message.readUInt16BE(next)
          const rdlength = message.readUInt16BE(next + 8)
          let detail = ''
          if (type === TYPE.SRV) {
            const srv = decodeName(message, next + 10 + 6)
            detail = ` -> ${srv.name}:${message.readUInt16BE(next + 10 + 4)}`
          } else if (type === TYPE.PTR) {
            detail = ` -> ${decodeName(message, next + 10).name}`
          } else if (type === TYPE.A) {
            detail = ` -> ${[...message.subarray(next + 10, next + 10 + rdlength)].join('.')}`
          }
          out.push(`    ${name} type=${type}${detail}`)
          offset = next + 10 + rdlength
        }
        return out
      }
      console.log(`Reply: ${answers} answers, ${additionals} additional`)
      console.log([...describe(answers), ...describe(additionals)].join('\n'))
    } catch (error) {
      console.error(`Could not parse reply: ${error.message}`)
    }
    asker.close()
  })
  asker.bind(() => {
    asker.setMulticastInterface(address)
    const target = addressArg ?? ''
    if (target !== '') {
      asker.send(question, MDNS_PORT, target)
    } else {
      asker.send(question, MDNS_PORT, MDNS_GROUP)
    }
  })
  setTimeout(() => { console.error('No reply within 4 s.'); process.exit(1) }, 4000).unref?.()
} else {
  start()
  process.on('SIGINT', () => { stop(); process.exit(0) })
  process.on('SIGTERM', () => { stop(); process.exit(0) })
}
