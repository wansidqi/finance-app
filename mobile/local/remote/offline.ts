import { Directory, File, Paths } from "expo-file-system";

/**
 * Offline reads in server mode: when a remote read cannot reach the server
 * (ServerApiError status 0), the local service falls back to this phone's
 * SQLite mirror and records it here so the UI can say so. Writes never fall
 * back — they keep the clear error. Mirror freshness is stamped to a small
 * file by services/server-export.ts whenever the mirror is refreshed.
 */

let lastFallbackAt: string | null = null;
const listeners = new Set<() => void>();

// Duck-typed (name + status) so this module needs no import from server-api,
// which imports noteRemoteSuccess from here — one-way dependency, no cycle.
export function isOfflineError(err: unknown): boolean {
  return err instanceof Error && err.name === "ServerApiError" && (err as { status?: unknown }).status === 0;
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

/** Lazily built: Paths is unavailable in some test environments, and this module is imported by every service. */
function stampFile(): File | null {
  try {
    const dir = new Directory(Paths.document, "backup-safety");
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return new File(dir, STAMP_NAME);
  } catch {
    return null;
  }
}

export async function writeMirrorStamp(at: string): Promise<void> {
  try {
    const file = stampFile();
    if (!file) return;
    if (file.exists) file.delete();
    file.write(JSON.stringify({ at }));
  } catch {
    // A missing stamp only means the banner cannot show a time.
  } finally {
    // Wake the banner so it re-reads the stamp (and hides if a refresh just landed).
    listeners.forEach((fn) => fn());
  }
}

export async function getLastMirrorAt(): Promise<string | null> {
  try {
    const file = stampFile();
    if (!file?.exists) return null;
    const parsed = JSON.parse(new TextDecoder().decode(await file.bytes())) as { at?: unknown };
    return typeof parsed.at === "string" ? parsed.at : null;
  } catch {
    return null;
  }
}
