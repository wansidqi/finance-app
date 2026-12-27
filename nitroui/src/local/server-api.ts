import { getServerUrl, SUPPORTED_API_VERSION } from "./data-source";
import { noteRemoteSuccess } from "./remote/offline";
import { clearServerSession, getServerSession } from "./server-session";
import { downloadFile, isFileSystemError } from "@/platform/file-system";

/**
 * The one HTTP client the server-mode implementations (`local/remote/*.ts`) use.
 *
 * Headers sent on every call:
 * - authorization: Bearer <session key> once signed in (local/server-session.ts). A 401 on a
 *   request that sent one means the session ended: the key is dropped and the app asks to sign in.
 *   There is no header-trust bypass: live tests register a real account and sign in like the app.
 * - x-tz-offset: this phone's offset in minutes east of UTC (reports/calendar maths are done in the client's calendar).
 * - x-today: the phone's local date, YYYY-MM-DD (recurring "due today").
 * - x-state: the state detected from GPS (zakat nisab), when known.
 * - x-api-version: the wire version this build speaks (data-source.ts). The server
 *   currently only records it; when a breaking change ships it can answer 426 to
 *   builds below its minimum, which the error branch below turns into plain words.
 */
export class ServerApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ServerApiError";
    this.status = status;
  }
}

// Reads fail over to the offline mirror quickly; writes get longer (a payment shouldn't be rushed).
const GET_TIMEOUT_MS = 8_000;
const WRITE_TIMEOUT_MS = 30_000;
let stateKey: string | null = null;

/** Set by the nisab/state code once a state is known; sent as x-state. */
export function setServerState(state: string | null): void {
  stateKey = state;
}

export const SIGNED_OUT_MESSAGE = "You were signed out of the data server. Sign in again to see your server data.";

export function localToday(now = new Date()): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function tzOffsetMinutes(now = new Date()): number {
  return -now.getTimezoneOffset();
}

export interface RequestOptions {
  headers?: Record<string, string>;
}

/** JSON request. Resolves to the parsed body (undefined for 204). Throws ServerApiError with the server's message. */
export async function serverRequest<T = any>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
  const base = await getServerUrl();
  if (!base) throw new ServerApiError(0, "No data server address is set. Enter your computer's IP address on the Backup screen.");
  const session = getServerSession();
  // Signed out, nothing can succeed except the auth endpoints themselves: classify
  // as offline (status 0) without a round-trip, so reads fall back to the mirror
  // instead of storming 401s behind the sign-in gate. Writes queue behind it —
  // unreachable in the gated UI, and capture ingest simply stays queued.
  if (!session && !path.startsWith("/api/auth/")) {
    throw new ServerApiError(0, "Not signed in.");
  }
  const headers: Record<string, string> = {
    ...(session ? { authorization: `Bearer ${session.token}` } : {}),
    "x-tz-offset": String(tzOffsetMinutes()),
    "x-today": localToday(),
    "x-api-version": String(SUPPORTED_API_VERSION),
    ...(stateKey ? { "x-state": stateKey } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...opts.headers,
  };
  const send = async (url: string): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), method === "GET" ? GET_TIMEOUT_MS : WRITE_TIMEOUT_MS);
    try {
      return await fetch(`${url.replace(/\/+$/, "")}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };
  let resp: Response;
  try {
    resp = await send(base);
  } catch (err: any) {
    // No LAN rediscovery: the address is a stable Tailscale MagicDNS name (or baked
    // per build), so an unreachable server is simply unreachable — reads fall back
    // to the SQLite mirror instead of scanning subnets.
    throw new ServerApiError(0, err?.name === "AbortError" ? "The server took too long to answer." : "Could not reach the server.");
  }
  if (resp.status === 204) {
    noteRemoteSuccess();
    return undefined as T;
  }
  const text = await resp.text();
  let json: any = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    // not JSON
  }
  if (resp.status === 401 && session) {
    // The key is no longer valid (expired, signed out elsewhere, password changed). Only drop it
    // if it is still the one in use: a sign-in may have replaced it while this request was out.
    if (getServerSession()?.token === session.token) await clearServerSession();
    throw new ServerApiError(401, SIGNED_OUT_MESSAGE);
  }
  if (!resp.ok) {
    // 426 = the server no longer speaks this build's wire version (future enforcement).
    const fallback =
      resp.status === 426 ? "This app is too old for this server. Update the app to continue." : `The server answered ${resp.status}.`;
    throw new ServerApiError(resp.status, json?.error ?? fallback);
  }
  noteRemoteSuccess();
  return json as T;
}

/**
 * Streams a binary response straight to a local file through the native file system
 * (no JSON/base64, no JS-side bytes). Maps failures to ServerApiError so offline fallback
 * and 404 handling match serverRequest.
 */
export async function serverDownloadFile(path: string, destUri: string): Promise<{ size: number; mimeType?: string }> {
  const base = await getServerUrl();
  if (!base) throw new ServerApiError(0, "No data server address is set. Enter your computer's IP address on the Backup screen.");
  const session = getServerSession();
  if (!session && !path.startsWith("/api/auth/")) throw new ServerApiError(0, "Not signed in.");
  const headers: Record<string, string> = {
    ...(session ? { authorization: `Bearer ${session.token}` } : {}),
    "x-api-version": String(SUPPORTED_API_VERSION),
  };
  try {
    const result = await downloadFile(`${base.replace(/\/+$/, "")}${path}`, destUri, { headers, overwrite: true });
    noteRemoteSuccess();
    return { size: result.size, ...(result.mimeType !== undefined ? { mimeType: result.mimeType } : {}) };
  } catch (err) {
    if (isFileSystemError(err) && err.code === "Network") {
      const status = err.status ?? 0;
      if (status === 401 && session) {
        if (getServerSession()?.token === session.token) await clearServerSession();
        throw new ServerApiError(401, SIGNED_OUT_MESSAGE);
      }
      if (status === 0) throw new ServerApiError(0, "Could not reach the server.");
      throw new ServerApiError(status, `The server answered ${status}.`);
    }
    throw err;
  }
}

// Concurrent identical GETs share one in-flight request (e.g. Home's assets
// query and the all-allocations query both fetching /api/assets/allocations).
// Keyed by path + headers + the current session so accounts never share data.
const inFlightGets = new Map<string, Promise<unknown>>();

export const serverGet = <T = any>(path: string, opts?: RequestOptions): Promise<T> => {
  const sessionToken = getServerSession()?.token ?? "";
  const headerKey = opts?.headers ? JSON.stringify(Object.entries(opts.headers).sort()) : "";
  const key = `${sessionToken}\u0000${stateKey ?? ""}\u0000${path}\u0000${headerKey}`;
  const existing = inFlightGets.get(key);
  if (existing) return existing as Promise<T>;
  const request = serverRequest<T>("GET", path, undefined, opts);
  inFlightGets.set(key, request);
  const clear = () => {
    if (inFlightGets.get(key) === request) inFlightGets.delete(key);
  };
  void request.then(clear, clear);
  return request;
};
export const serverPost = <T = any>(path: string, body?: unknown, opts?: RequestOptions) => serverRequest<T>("POST", path, body ?? {}, opts);
export const serverPut = <T = any>(path: string, body: unknown, opts?: RequestOptions) => serverRequest<T>("PUT", path, body, opts);
export const serverPatch = <T = any>(path: string, body: unknown, opts?: RequestOptions) => serverRequest<T>("PATCH", path, body, opts);
export const serverDelete = <T = any>(path: string, opts?: RequestOptions) => serverRequest<T>("DELETE", path, undefined, opts);
