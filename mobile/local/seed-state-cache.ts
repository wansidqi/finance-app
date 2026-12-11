import * as SecureStore from "expo-secure-store";

/**
 * Last-known one-time-seed flag (server data_seed_state), cached on this phone so
 * seeded installs stay seeded in the UI even when the server is unreachable.
 * Without this, an offline launch couldn't read the flag and the data-source
 * toggle reappeared as if nothing had ever been seeded.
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

/**
 * The data-source toggle is shown only while it can still matter: the account
 * is not (known) seeded and this phone actually holds local data that device
 * mode would read. Seeded installs never see it; empty phones don't either.
 * While local data presence is still unknown, fall back to the seeded flag alone.
 */
export function shouldShowDataSourceToggle(seeded: boolean | null, localHasData: boolean | null): boolean {
  if (seeded === true) return false;
  if (localHasData === null) return true;
  return localHasData;
}
