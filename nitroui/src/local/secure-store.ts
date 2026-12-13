import Keychain, { ACCESSIBLE } from "nitro-keychain";
import { LegacySecureStore } from "app-legacysecurestore";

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
 * Phase-6 migration (implemented): on an in-place upgrade from the Expo
 * app, `getItemAsync` falls back to {@link LegacySecureStore.readLegacy}
 * when nitro-keychain has no item — Android "SecureStore" prefs
 * (AES-GCM/Keystore), iOS service "app:no-auth" Keychain items — then
 * writes the value through the nitro `setItemAsync` path (WHEN_UNLOCKED
 * pinning included) and only after that write succeeds deletes the
 * legacy entry. The legacy entry is removed last and the nitro item is
 * written first, so a crash mid-migration never loses the value: the
 * next read simply migrates again. This is load-bearing for
 * `finance_backup_encryption_key_v1`: `getOrCreateEncryptionKey` sees
 * the migrated value and never re-mints over a legacy one.
 *
 * Failure handling: a legacy read failure resolves `null` (never masks
 * the nitro miss, never rejects); a failed migration write leaves the
 * legacy entry in place and still returns the legacy value (rejecting
 * would make callers like `getOrCreateEncryptionKey` mint a fresh key
 * over the only copy). The legacy reader only works on an in-place
 * upgrade (same app sandbox/signing) — fresh installs get `null`,
 * which is correct.
 *
 * Remaining verification: device test pending — install the NitroUI
 * build over a real Expo install (same applicationId/signing) with a
 * signed-in session and a backup key, confirm values migrate exactly
 * once and subsequent reads come from nitro-keychain. See
 * MIGRATION_PLAN.md Phase 6.
 */

const SERVICE_PREFIX = "com.lumvyr.zakattracker.secure";

const serviceFor = (key: string) => `${SERVICE_PREFIX}.${key}`;

export async function getItemAsync(key: string): Promise<string | null> {
  const creds = await Keychain.getGenericPassword({
    service: serviceFor(key),
  });
  if (creds) return creds.password;

  // Phase-6 legacy fallback (see header). The native reader never
  // rejects, but guard anyway: a migration failure must degrade to the
  // nitro null, not throw.
  let legacy: string | null;
  try {
    legacy = await LegacySecureStore.readLegacy(key);
  } catch {
    return null;
  }
  if (legacy === null) return null;

  try {
    await setItemAsync(key, legacy);
  } catch {
    // Nitro write failed: keep the legacy entry (next read retries)
    // and still hand back the value — losing it here could make
    // getOrCreateEncryptionKey mint a replacement backup key.
    return legacy;
  }
  try {
    await LegacySecureStore.deleteLegacy(key);
  } catch {
    // Value is already safe in nitro-keychain; a leftover legacy entry
    // is shadowed by the nitro hit on every later read.
  }
  return legacy;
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
  // Drop any legacy leftover too, or the next getItemAsync would
  // resurrect a just-deleted value from the Expo-era store (e.g. a
  // sign-out before any post-upgrade read). Best-effort: the nitro
  // deletion already succeeded.
  try {
    await LegacySecureStore.deleteLegacy(key);
  } catch {
    // Native deleteLegacy never rejects; guard anyway.
  }
}
