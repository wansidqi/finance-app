import Constants from "@/platform/constants";
import * as SecureStore from "@/local/secure-store";
import { DATA_API_URL } from "./env.generated";

/**
 * The data server's address, plus build/gate helpers — nothing about a
 * data-source choice, because there isn't one anymore.
 *
 * Retirement phase 2b chunk 5 (final): the app is server-first always.
 * Signed-out is ALWAYS gated (`shouldShowSignInGate`) and signed-in
 * reads/writes are remote-first unconditionally; this phone's SQLite is
 * only the offline mirror + write queue (services/server-export.ts), never
 * a browsable alternative store. The old mode flag in secure storage is
 * purged once at startup (`purgeLegacyDataSourceKey`).
 *
 * Device-only things (Drive backup, nisab/Hijri/location caches) stay local;
 * theme, dock and capture follow the server like everything else.
 */
const SOURCE_KEY = "data_source_mode";
const URL_KEY = "data_server_url";
const HEALTH_TIMEOUT_MS = 5000;

/**
 * One-time startup cleanup of the retired mode machinery: deletes the legacy
 * mode key, and also any server address saved by an older build (there is no
 * server-address UI anymore, so the baked-in address or the __DEV__-based
 * dev/prod default below applies — the discard the old startup init used to do). Fire-and-forget;
 * never throws.
 */
export async function purgeLegacyDataSourceKey(): Promise<void> {
  await SecureStore.deleteItemAsync(SOURCE_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(URL_KEY).catch(() => {});
}

/**
 * Development/production data-server defaults when nothing is typed in the app
 * and nothing is baked in (`DATA_API_URL` from .env, via gen-env): development
 * builds (`__DEV__`, i.e. `nitro-ui start`) use this PC over Tailscale
 * MagicDNS; release bundles (`bun run android|ios --release`) use the
 * production server (PRODUCTION_SERVER_URL below), reached over HTTPS via
 * Cloudflare. A baked `DATA_API_URL` (.env at bundle time) wins over both
 * (getServerUrl()) — e.g. point a dev session at production temporarily by
 * exporting it before `nitro-ui start`. The dev name is stable across DHCP
 * changes and reboots, and the phone only needs the Tailscale app connected
 * for that route (any network, not just the home LAN); production needs no
 * tunnel. Replace with the staging https URL when that exists.
 */
export const DEFAULT_SERVER_URL = "http://rog.tail17f198.ts.net:3000";

/** Production data-server address, used by release bundles when nothing is baked in. */
export const PRODUCTION_SERVER_URL = "https://finance-server.sidqi.me";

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
 * data-source toggle (see the header above): the app is server-first always.
 */
export function dataSourceControlsVisible(): boolean {
  return true;
}

/**
 * Sign-in gate (pure). Signed-out is ALWAYS gated — every screen requires a
 * session, so legacy on-this-phone data is only reachable through the guided
 * sign-in + one-time seed flow (Backup), never by browsing signed-out.
 */
export function shouldShowSignInGate(signedIn: boolean): boolean {
  return !signedIn;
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

/** The address typed in the app, else the one baked into the build (`DATA_API_URL` from .env), else the production default.
 *
 *  Nitro port note (2026-12-13): the Nitro bundler only defines
 *  `__DEV__`/`process.env.NODE_ENV` — it does NOT inline env vars
 *  the way Metro/EAS do (verified in the served dev
 *  bundle), so the process.env branch below is always empty on device.
 *  Plain-name `.env` values reach the bundle instead via
 *  scripts/gen-env.mjs (DATA_API_URL in env.generated.ts, generated by
 *  build-apk.ps1 / scripts/start.ts) — that is the baked branch that
 *  works. Mobile's `__DEV__ ? rog : production` split therefore
 *  silently pinned dev builds to rog:3000, where no backend runs by
 *  default (sign-in: "The server took too long to answer"). This was
 *  already the intent of the former D:\nui-only override; it now lives
 *  here. To develop against a locally-running backend on this PC, change
 *  the fallback to DEFAULT_SERVER_URL (rog) — there is no runtime
 *  server-address UI anymore (the saved URL is purged at startup). */
export async function getServerUrl(): Promise<string | null> {
  // Never trust a saved URL: the server-address UI is gone, so any stored
  // value is a leftover from an older build (e.g. a Tailscale hostname that
  // is unreachable without Tailscale). The build's baked DATA_API_URL (or
  // PRODUCTION_SERVER_URL) is the single source of truth; startup still
  // purges the legacy key.
  const baked = DATA_API_URL || process.env.DATA_API_URL;
  return baked ? baked.replace(/\/+$/, "") : PRODUCTION_SERVER_URL;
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
