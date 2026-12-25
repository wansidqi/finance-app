import { Directory, File, Paths } from "@/platform/file-system";
import { getServerSession } from "../server-session";

/**
 * Offline reads in server mode: when a remote read cannot reach the server
 * (see isOfflineError), the local service falls back to this phone's SQLite
 * mirror and records it here so the UI can say so. Writes never fall
 * back — they keep the clear error. Mirror freshness is stamped to a small
 * file by services/server-export.ts whenever the mirror is refreshed.
 *
 * The stamp also records WHICH account the mirror was pulled for
 * (`userId`, from local/server-session.ts — safe to import here: that module
 * only touches expo-secure-store, and server-api.ts already imports both).
 * services/server-export.ts reads it back to wipe the previous account's
 * local data when a different account signs in on this phone.
 */

let lastFallbackAt: string | null = null;
const listeners = new Set<() => void>();

// Duck-typed (name + status) so this module needs no import from server-api,
// which imports noteRemoteSuccess from here — one-way dependency, no cycle.
//
// Status 0 is raised by server-api.ts itself when fetch never lands (network
// failure, timeout, signed-out). Statuses 502/503/504 must count the same:
// in production the app talks to https://finance-server.sidqi.me through
// Cloudflare, so a down backend never surfaces as a failed fetch — the proxy
// answers 502 Bad Gateway instead (503/504 likewise when the origin is
// unavailable or times out). Treating only status 0 as offline left Home on
// the error plate ("The server answered 502.") while the banner above it,
// driven by an earlier fallback, claimed local data was being shown.
const OFFLINE_STATUSES: ReadonlySet<number> = new Set([0, 502, 503, 504]);

export function isOfflineError(err: unknown): boolean {
  if (!(err instanceof Error) || err.name !== "ServerApiError") return false;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" && OFFLINE_STATUSES.has(status);
}

export function noteOfflineFallback(): void {
  lastFallbackAt = new Date().toISOString();
  listeners.forEach((fn) => fn());
}

/** A server round-trip just succeeded: any offline state is over. */
export function noteRemoteSuccess(): void {
  if (lastFallbackAt === null) return;
  lastFallbackAt = null;
  listeners.forEach((fn) => fn());
}

export function getLastOfflineFallbackAt(): string | null {
  return lastFallbackAt;
}

export function subscribeOfflineFallback(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const STAMP_NAME = "server-mirror.json";

/** Lazily built: Paths is unavailable in some test environments, and this module is imported by every service.
 * Async because the NitroUI file-system adapter is promise-based (Expo's was sync). */
async function stampFile(): Promise<File | null> {
  try {
    const dir = new Directory(Paths.document, "backup-safety");
    if (!(await dir.exists())) await dir.create({ intermediates: true });
    return new File(dir, STAMP_NAME);
  } catch {
    return null;
  }
}

export async function writeMirrorStamp(at: string): Promise<void> {
  try {
    const file = await stampFile();
    if (!file) return;
    if (await file.exists()) await file.delete();
    await file.write(JSON.stringify({ at, userId: getServerSession()?.userId ?? null }));
  } catch {
    // A missing stamp only means the banner cannot show a time.
  } finally {
    // Wake the banner so it re-reads the stamp (and hides if a refresh just landed).
    listeners.forEach((fn) => fn());
  }
}

async function readMirrorStamp(): Promise<{ at: string | null; userId: string | null }> {
  try {
    const file = await stampFile();
    const empty = { at: null, userId: null };
    if (!file || !(await file.exists())) return empty;
    const parsed = JSON.parse(new TextDecoder().decode(await file.bytes())) as { at?: unknown; userId?: unknown };
    return {
      at: typeof parsed.at === "string" ? parsed.at : null,
      userId: typeof parsed.userId === "string" ? parsed.userId : null,
    };
  } catch {
    return { at: null, userId: null };
  }
}

export async function getLastMirrorAt(): Promise<string | null> {
  return (await readMirrorStamp()).at;
}

/** The account the on-device mirror was last pulled for; null on installs whose stamp predates the userId field (or no stamp). */
export async function getMirrorUserId(): Promise<string | null> {
  return (await readMirrorStamp()).userId;
}

/**
 * Forgets the stamp (used when this phone's local data is pruned for an
 * account switch/sign-out): without it, the next mirror refresh would treat
 * the previous account's pull time as fresh and skip pulling the new
 * account's data, and the stale owner would re-trigger the wipe every kick.
 */
export async function clearMirrorStamp(): Promise<void> {
  try {
    const file = await stampFile();
    if (file && (await file.exists())) await file.delete();
  } catch {
    // A missing stamp only means the banner cannot show a time.
  } finally {
    listeners.forEach((fn) => fn());
  }
}
