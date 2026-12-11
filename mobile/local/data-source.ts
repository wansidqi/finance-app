import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { getCachedSeeded } from "./seed-state-cache";
import { getServerSession } from "./server-session";

/**
 * Where the app reads its data from, plus the data server's address.
 *
 * Retirement phase 1: the manual data-source toggle is removed and the mode is
 * automatic — seeded installs are Server mode, unseeded installs stay on this
 * phone until the one-time seed. Phase 2b: reads dispatch on
 * `shouldUseLocalReads()` and writes on `shouldUseLocalWrites()` (both:
 * signed-out or known-unseeded installs stay on this phone; signed-in seeded
 * installs are remote-first with the local mirror/outbox as the offline
 * fallback). `isServerMode()`/`setDataSource` remain for the outbox flush
 * gate, server-export/import, the root layout and tests until later chunks
 * delete them.
 *
 * Device-only things (Drive backup, nisab/Hijri/location caches) stay local; theme, dock
 * and capture follow the server in Server mode like everything else.
 *
 * The mode is kept in secure storage, not in the database: a switch kept in the database it
 * switches away from would be carried along by a backup restore. It is mirrored in memory so
 * `isServerMode()` can be synchronous; `initDataSource()` loads it once at startup.
 * Seeded installs are flipped to Server mode once, at seed/startup
 * (`ensureSeededServerMode` in services/server-export.ts).
 */
export type DataSource = "device" | "server";

const SOURCE_KEY = "data_source_mode";
const URL_KEY = "data_server_url";
const HEALTH_TIMEOUT_MS = 5000;

/**
 * Default data-server address for every build when nothing is typed in the app
 * and nothing is baked in (`EXPO_PUBLIC_DATA_API_URL`): this PC over Tailscale
 * MagicDNS. The name is stable across DHCP changes and reboots, the phone only
 * needs the Tailscale app connected (any network, not just the home LAN), and
 * the plain-http traffic runs inside the encrypted WireGuard tunnel. Replace
 * with the staging https URL when that exists.
 */
export const DEFAULT_SERVER_URL = "http://rog.tail17f198.ts.net:3000";

/**
 * The data-server wire version this build speaks (scriptc-backend/src/shared/version.ts).
 * Sent as `x-api-version` on every request so the server can tell old builds apart.
 * Deliberately NOT the app semver: UI-only releases bump the app version, not wire compat.
 */
export const SUPPORTED_API_VERSION = 1;

/** The build variant (`APP_VARIANT` at build time): "development" or "" for preview/production. */
export function appVariant(): string {
  const v = (Constants.expoConfig?.extra as { appVariant?: string } | undefined)?.appVariant;
  return v ?? "";
}

/**
 * The data-server controls are shown in every build. There is no manual
 * data-source toggle (retirement phase 1, see the header above): the mode is
 * automatic, and unseeded installs only contact the server for sign-in/seed.
 */
export function dataSourceControlsVisible(): boolean {
  return true;
}

let current: DataSource = "device";
const listeners = new Set<(mode: DataSource) => void>();

/** True when screens should read and write the data server instead of this phone's SQLite. */
export function isServerMode(): boolean {
  return current === "server";
}

/**
 * Phase 2a sign-in gate (pure). Fresh installs — no session, not yet in Server
 * mode, and no local user data — must sign in/up before using the app, then
 * activate straight into Server mode. Legacy device-mode users WITH local
 * data are not gated here (they keep the guided sign-in + seed path via
 * Backup). Signed-out seeded users are already gated via `serverMode`.
 * `localEmpty === null` means the local check has not landed yet: only
 * `serverMode` gates then, so the gate never flashes before the check.
 */
export function shouldShowSignInGate(signedIn: boolean, serverMode: boolean, localEmpty: boolean | null): boolean {
  return !signedIn && (serverMode || localEmpty === true);
}

/**
 * Preseed installs: signed-out, or signed in but known-unseeded (the cached
 * seed state says the one-time seed has not happened). A null cached seed
 * state (never fetched) with a session is NOT preseed — an unseeded signed-in
 * user only lands here once a seed-state fetch writes cache=false (see
 * ensureSeededServerMode / server-import-card).
 */
async function isPreseedInstall(): Promise<boolean> {
  if (!getServerSession()) return true;
  return (await getCachedSeeded()) === false;
}

/**
 * Read predicate (retirement phase 2b): preseed installs read this phone
 * directly (no remote attempt); signed-in seeded installs read remote-first
 * with the local mirror as the offline fallback.
 */
export async function shouldUseLocalReads(): Promise<boolean> {
  return isPreseedInstall();
}

/**
 * Write predicate (retirement phase 2b, chunk 2): same preseed test as the
 * reads. Preseed writes apply locally only (never queued); signed-in seeded
 * writes go remote-first, falling back to the local mirror + outbox queue on
 * a network error.
 */
export async function shouldUseLocalWrites(): Promise<boolean> {
  return isPreseedInstall();
}

/** Subscribe to switches (the root layout refetches every query on one). Returns the unsubscribe. */
export function onDataSourceChange(fn: (mode: DataSource) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Loads the saved choice into memory. Call once before the first screen reads data. */
export async function initDataSource(): Promise<DataSource> {
  current = (await SecureStore.getItemAsync(SOURCE_KEY)) === "server" ? "server" : "device";
  // There is no server-address UI anymore: discard any address saved by an older
  // build (typed LAN IP, or one saved by rediscovery in a previous session) so
  // the baked-in address or DEFAULT_SERVER_URL applies. Rediscovery during a
  // session can still save one for that session.
  await SecureStore.deleteItemAsync(URL_KEY).catch(() => {});
  return current;
}

export async function getDataSource(): Promise<DataSource> {
  return current === "server" || (await SecureStore.getItemAsync(SOURCE_KEY)) === "server" ? "server" : "device";
}

export async function setDataSource(mode: DataSource): Promise<void> {
  await SecureStore.setItemAsync(SOURCE_KEY, mode);
  const changed = current !== mode;
  current = mode;
  if (changed) for (const fn of [...listeners]) fn(mode);
}

const BAD_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"];

export class ServerUrlError extends Error {}

/**
 * Turns what was typed ("192.168.100.117:3000") into a base URL ("http://192.168.100.117:3000").
 * localhost and loopback are rejected: on a phone they mean the phone itself, never the computer
 * running the server, so use the computer's network (IP) address.
 */
export function normalizeServerUrl(input: string): string {
  let text = input.trim();
  if (text === "") throw new ServerUrlError("Enter the server address, for example 192.168.100.117:3000.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `http://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ServerUrlError("That is not a valid address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ServerUrlError("The address must start with http:// or https://.");
  if (BAD_HOSTS.includes(url.hostname.toLowerCase())) {
    throw new ServerUrlError("localhost only means this phone. Use your computer's IP address, for example 192.168.100.117.");
  }
  return `${url.protocol}//${url.host}`;
}

/** The address typed in the app, else the one baked into the build (`EXPO_PUBLIC_DATA_API_URL`), else this PC's Tailscale name. */
export async function getServerUrl(): Promise<string | null> {
  const saved = await SecureStore.getItemAsync(URL_KEY);
  if (saved) return saved;
  const baked = process.env.EXPO_PUBLIC_DATA_API_URL;
  return baked ? baked.replace(/\/+$/, "") : DEFAULT_SERVER_URL;
}

/** Saves a typed address (validated) and returns it; an empty string clears it back to the baked-in one. */
export async function setServerUrl(input: string): Promise<string | null> {
  if (input.trim() === "") {
    await SecureStore.deleteItemAsync(URL_KEY);
    return getServerUrl();
  }
  const url = normalizeServerUrl(input);
  await SecureStore.setItemAsync(URL_KEY, url);
  return url;
}

export interface ServerCheck {
  ok: boolean;
  message: string;
  /** Wire versions advertised by GET /health; null on pre-versioning servers (always compatible). */
  apiVersion: number | null;
  minClientApiVersion: number | null;
}

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Calls GET /health so a wrong address, a firewall or a stopped server shows up before any data moves. */
export async function checkServer(baseUrl: string): Promise<ServerCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const resp = await fetch(`${baseUrl.replace(/\/+$/, "")}/health`, { signal: controller.signal });
    if (!resp.ok) return { ok: false, message: `The server answered ${resp.status}.`, apiVersion: null, minClientApiVersion: null };
    let body: { api_version?: unknown; min_client_api_version?: unknown } | null = null;
    try {
      body = typeof resp.json === "function" ? await resp.json() : null;
    } catch {
      body = null; // an older/other server: no version fields, assumed compatible
    }
    const apiVersion = numOrNull(body?.api_version);
    const minClientApiVersion = numOrNull(body?.min_client_api_version);
    if (minClientApiVersion !== null && minClientApiVersion > SUPPORTED_API_VERSION) {
      return {
        ok: false,
        message: "This app is too old for this server. Update the app to keep using it.",
        apiVersion,
        minClientApiVersion,
      };
    }
    return { ok: true, message: "Server reachable.", apiVersion, minClientApiVersion };
  } catch (err: any) {
    return {
      ok: false,
      message:
        err?.name === "AbortError"
          ? "No answer. Check the IP address, that the server is running, and that the phone is on the same Wi-Fi."
          : "Could not reach the server. Check the IP address and the port.",
      apiVersion: null,
      minClientApiVersion: null,
    };
  } finally {
    clearTimeout(timer);
  }
}
