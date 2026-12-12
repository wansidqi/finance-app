import * as SecureStore from "@/local/secure-store";

/**
 * Last-known one-time-seed flag (server data_seed_state), cached on this phone so
 * seeded installs stay seeded in the UI even when the server is unreachable.
 * Without this, an offline launch couldn't read the flag and a seeded install
 * would look unseeded.
 */
const KEY = "data_seed_state_cache";

export async function getCachedSeeded(): Promise<boolean | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { seeded?: unknown };
    return typeof parsed.seeded === "boolean" ? parsed.seeded : null;
  } catch {
    return null;
  }
}

export async function cacheSeeded(seeded: boolean): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify({ seeded, at: Date.now() }));
  } catch {
    // A failed cache write only means the next offline launch re-reads the server.
  }
}
