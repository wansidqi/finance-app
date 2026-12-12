import * as Crypto from "@/platform/crypto";
import * as SecureStore from "@/local/secure-store";

/**
 * This phone's stable device ID, sent as `device_id` when a transaction is
 * created (directly, Pay now, or by recording a repeat) so the server can
 * soft-flag a likely cross-device duplicate: the same amount and account
 * recorded within an hour from a *different* device (Layer 2).
 *
 * The ID is generated once (expo-crypto UUID), persisted in secure storage,
 * and memoized in memory for the rest of the process. It is a per-install
 * ID, not a credential. Best-effort: when secure storage and UUID
 * generation are both unavailable it returns null and callers simply send
 * no device_id (the create still goes through, unflagged).
 */
const DEVICE_ID_KEY = "notification_device_id";

let memoizedId: string | null = null;
let inFlight: Promise<string | null> | null = null;

export async function getOrCreateDeviceId(): Promise<string | null> {
  if (memoizedId) return memoizedId;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
      if (existing) {
        memoizedId = existing;
        return existing;
      }
    } catch {
      // Fall through to generating a fresh ID below.
    }
    let fresh: string | null = null;
    try {
      const generated = Crypto.randomUUID();
      fresh = typeof generated === "string" && generated.trim() !== "" ? generated : null;
    } catch {
      return null;
    }
    if (fresh === null) return null;
    memoizedId = fresh;
    try {
      await SecureStore.setItemAsync(DEVICE_ID_KEY, fresh);
    } catch {
      // A failed persist only means a later cold start mints a new ID (which
      // the server then sees as a new device) — this process keeps `fresh`.
    }
    return fresh;
  })();
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}
