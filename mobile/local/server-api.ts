import { getServerUrl } from "./data-source";
import { rediscoverServer } from "./server-discovery";
import { clearServerSession, getServerSession } from "./server-session";

/**
 * The one HTTP client the server-mode implementations (`local/remote/*.ts`) use.
 *
 * Headers sent on every call:
 * - authorization: Bearer <session key> once signed in (local/server-session.ts). A 401 on a
 *   request that sent one means the session ended: the key is dropped and the app asks to sign in.
 * - x-user-id: development only, and only when no one is signed in and a user is named (live tests,
 *   EXPO_PUBLIC_DATA_USER_ID). The server ignores it unless started with AUTH_DEV_USER_HEADER=1.
 * - x-tz-offset: this phone's offset in minutes east of UTC (reports/calendar maths are done in the client's calendar).
 * - x-today: the phone's local date, YYYY-MM-DD (recurring "due today").
 * - x-state: the state detected from GPS (zakat nisab), when known.
 */
export class ServerApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ServerApiError";
    this.status = status;
  }
}

const TIMEOUT_MS = 30_000;
let stateKey: string | null = null;
let userIdOverride: string | null = null;

/** Set by the nisab/state code once a state is known; sent as x-state. */
export function setServerState(state: string | null): void {
  stateKey = state;
}

/** Tests only: act as another user so seeded data is never touched. */
export function setServerUserId(id: string | null): void {
  userIdOverride = id;
}

/** The development user named for x-user-id, or null (the normal case: use the session). */
export function serverUserId(): string | null {
  return userIdOverride ?? process.env.EXPO_PUBLIC_DATA_USER_ID ?? null;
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
  const devUser = session ? null : serverUserId();
  const headers: Record<string, string> = {
    ...(session ? { authorization: `Bearer ${session.token}` } : {}),
    ...(devUser ? { "x-user-id": devUser } : {}),
    "x-tz-offset": String(tzOffsetMinutes()),
    "x-today": localToday(),
    ...(stateKey ? { "x-state": stateKey } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...opts.headers,
  };
  const send = async (url: string): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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
    // The computer may have a new IP address: look for the server on the network and try once more there.
    const moved = await rediscoverServer().catch(() => null);
    if (moved && moved !== base.replace(/\/+$/, "")) {
      try {
        resp = await send(moved);
      } catch {
        throw new ServerApiError(0, "Could not reach the server.");
      }
    } else {
      throw new ServerApiError(0, err?.name === "AbortError" ? "The server took too long to answer." : "Could not reach the server.");
    }
  }
  if (resp.status === 204) return undefined as T;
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
  if (!resp.ok) throw new ServerApiError(resp.status, json?.error ?? `The server answered ${resp.status}.`);
  return json as T;
}

export const serverGet = <T = any>(path: string, opts?: RequestOptions) => serverRequest<T>("GET", path, undefined, opts);
export const serverPost = <T = any>(path: string, body?: unknown, opts?: RequestOptions) => serverRequest<T>("POST", path, body ?? {}, opts);
export const serverPut = <T = any>(path: string, body: unknown, opts?: RequestOptions) => serverRequest<T>("PUT", path, body, opts);
export const serverPatch = <T = any>(path: string, body: unknown, opts?: RequestOptions) => serverRequest<T>("PATCH", path, body, opts);
export const serverDelete = <T = any>(path: string, opts?: RequestOptions) => serverRequest<T>("DELETE", path, undefined, opts);
