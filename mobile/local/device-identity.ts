import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * This phone's stable identity for the server's device registry
 * (`POST /api/devices/register` — see services/device-registration.ts).
 *
 * The ID is generated once (expo-crypto UUID), persisted in secure storage,
 * and memoized in memory for the rest of the process, so every registration
 * from this install presents the same device and the server can elect a
 * single reminder-notification owner across a user's phones. It is a
 * per-install ID, not an account credential: it is only ever sent with the
 * signed-in session's Bearer token.
 */
const DEVICE_ID_KEY = "notification_device_id";

let memoizedId: string | null = null;
let inFlight: Promise<string> | null = null;

export async function getOrCreateDeviceId(): Promise<string> {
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
    const fresh = Crypto.randomUUID();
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

/**
 * Best available human label for this device, sent as `deviceName` on
 * registration so the owner device is recognizable in the settings status
 * line. `Constants.deviceName` when the OS provides one (e.g. "Alex's
 * iPhone"), otherwise a platform label — no extra deps.
 */
export function getDeviceName(): string {
  const named = Constants.deviceName?.trim();
  if (named) return named;
  if (Platform.OS === "ios") return "iPhone";
  if (Platform.OS === "android") return "Android phone";
  return `${Platform.OS} device`;
}
