import { getServerUrl, setServerUrl } from "./data-source";

/**
 * Finds the data server on the local network when its address has changed (DHCP gave the computer a new IP).
 *
 * The phone cannot read its own IP without a native module, so the search starts from what it already knows:
 * the /24 networks of the saved and built-in addresses come first, then the usual home-router ranges. Each
 * address is asked for GET /health, and only an answer that names this server (`app: "finance-server"`) counts,
 * so another service on port 3000 is never mistaken for it.
 */
export const SERVER_APP_NAME = "finance-server";
const DEFAULT_PORT = 3000;
const COMMON_SUBNETS = ["192.168.0", "192.168.1", "192.168.100", "192.168.43", "192.168.2", "10.0.0", "10.0.1", "172.20.10"];
const PROBE_TIMEOUT_MS = 800;
const CONCURRENCY = 48;
const MISS_COOLDOWN_MS = 20_000;

export interface DiscoveryOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  concurrency?: number;
  /** Called with the network being searched, e.g. "192.168.0.x". */
  onProgress?: (subnet: string) => void;
  /** Subnets and port to start from (derived from the saved addresses when omitted). */
  hints?: string[];
}

function parseHost(url: string): { host: string; port: number } | null {
  try {
    const u = new URL(url);
    return { host: u.hostname, port: u.port ? Number(u.port) : DEFAULT_PORT };
  } catch {
    return null;
  }
}

function subnetOf(host: string): string | null {
  const m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(host);
  return m ? m[1] : null;
}

/** The networks to search, most likely first, without repeats. */
export function candidateSubnets(knownUrls: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  const add = (s: string | null) => {
    if (s && !out.includes(s)) out.push(s);
  };
  for (const u of knownUrls) {
    const p = u ? parseHost(u) : null;
    if (p) add(subnetOf(p.host));
  }
  for (const s of COMMON_SUBNETS) add(s);
  return out;
}

async function probe(base: string, timeoutMs: number, fetchImpl: typeof fetch): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`${base}/health`, { signal: controller.signal });
    if (!resp.ok) return false;
    const body: any = await resp.json();
    return body?.app === SERVER_APP_NAME;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Searches the networks for the server; resolves to its base URL (http://ip:port) or null. */
export async function findServer(known: (string | null | undefined)[], opts: DiscoveryOptions = {}): Promise<string | null> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? PROBE_TIMEOUT_MS;
  const concurrency = opts.concurrency ?? CONCURRENCY;
  const port = known.map((u) => (u ? parseHost(u)?.port : undefined)).find((p) => p) ?? DEFAULT_PORT;
  const subnets = opts.hints ?? candidateSubnets(known);

  for (const subnet of subnets) {
    opts.onProgress?.(`${subnet}.x`);
    let found: string | null = null;
    let next = 1;
    const worker = async () => {
      while (found === null && next <= 254) {
        const base = `http://${subnet}.${next++}:${port}`;
        if (await probe(base, timeoutMs, fetchImpl)) found = found ?? base;
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, 254) }, worker));
    if (found) return found;
  }
  return null;
}

let inFlight: Promise<string | null> | null = null;
let lastMissAt = 0;

/**
 * Looks for the server and, when found, saves its new address. One search at a time; after a miss it waits
 * a while before searching again so a server that is simply switched off does not trigger a scan on every call.
 */
export function rediscoverServer(opts: DiscoveryOptions & { force?: boolean } = {}): Promise<string | null> {
  if (inFlight) return inFlight;
  if (!opts.force && Date.now() - lastMissAt < MISS_COOLDOWN_MS) return Promise.resolve(null);
  inFlight = (async () => {
    try {
      const known = [await getServerUrl(), process.env.EXPO_PUBLIC_DATA_API_URL];
      const url = await findServer(known, opts);
      if (url) await setServerUrl(url);
      else lastMissAt = Date.now();
      return url;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Tests only. */
export function resetDiscoveryState(): void {
  inFlight = null;
  lastMissAt = 0;
}
