import Keychain, { ACCESSIBLE } from "nitro-keychain";

/**
 * expo-secure-store-compatible wrapper over nitro-keychain.
 *
 * Same contract the Expo app relies on: `getItemAsync` resolves `null` when
 * the key is absent and rejects on storage errors; `setItemAsync` rejects on
 * failure; `deleteItemAsync` succeeds even when the key is absent.
 *
 * nitro-keychain is one credential per *service*, so each logical key gets
 * its own service (`<prefix>.<key>`, username = key). Accessibility is
 * pinned to `WHEN_UNLOCKED` to match expo-secure-store's default — nitro's
 * own default (`AFTER_FIRST_UNLOCK`) would silently loosen the items.
 *
 * TODO(phase-6): legacy expo-secure-store items (iOS service "app:no-auth",
 * Android "SecureStore" prefs) are NOT readable through nitro-keychain.
 * The in-place upgrade needs a one-time legacy reader in this wrapper
 * (read legacy -> write nitro -> delete legacy) — critically for
 * `finance_backup_encryption_key_v1`, which must never be re-minted over
 * a legacy value. See MIGRATION_PLAN.md Phase 6.
 */

const SERVICE_PREFIX = "com.lumvyr.zakattracker.secure";

const serviceFor = (key: string) => `${SERVICE_PREFIX}.${key}`;

export async function getItemAsync(key: string): Promise<string | null> {
  const creds = await Keychain.getGenericPassword({
    service: serviceFor(key),
  });
  return creds ? creds.password : null;
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (value === "") {
    await deleteItemAsync(key);
    return;
  }
  const result = await Keychain.setGenericPassword(key, value, {
    service: serviceFor(key),
    accessible: ACCESSIBLE.WHEN_UNLOCKED,
  });
  if (result === false) {
    throw new Error(`SecureStore: failed to store key ${key}`);
  }
}

export async function deleteItemAsync(key: string): Promise<void> {
  await Keychain.resetGenericPassword({ service: serviceFor(key) });
}
