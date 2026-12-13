import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/LegacySecureStore'

/**
 * One-time migration reader for values written by the Expo app's
 * `expo-secure-store` (see `src/local/secure-store.ts` for the wiring).
 *
 * Legacy formats (expo-secure-store 15):
 * - Android: SharedPreferences file "SecureStore", key
 *   `key_v1-<logicalKey>` (fallback: the bare logical key), value JSON
 *   `{ct, iv, tlen, scheme: "aes", keystoreAlias, requireAuthentication}`
 *   where ct/iv are Base64 and the ct bytes are AES-GCM ciphertext with
 *   the GCM tag appended (as produced by `Cipher.doFinal` on encrypt).
 *   The AES key lives in the AndroidKeyStore under the alias
 *   `AES/GCM/NoPadding:key_v1:keystoreUnauthenticated`.
 * - iOS: Keychain generic-password item, service `app:no-auth`,
 *   account and generic both `Data(key.utf8)`, value UTF-8.
 *
 * All operations are static: the legacy store is process-wide and there
 * is no per-instance state. `readLegacy` never throws — any failure
 * (missing item, corrupt JSON, wrong/invalidated key, unsupported
 * scheme) resolves `null`. `deleteLegacy` also never throws.
 *
 * This only works on an in-place upgrade (same app sandbox / signing):
 * on a fresh install there is no legacy data and every read is `null`.
 * The Android Keystore alias is shared across all keys and is
 * deliberately NOT deleted by `deleteLegacy` — deleting it per key
 * would break migration of the remaining keys; once every entry is
 * gone the orphaned key material is harmless.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridLegacySecureStore' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridLegacySecureStore' } })
export declare class LegacySecureStore extends HybridObject {
  /**
   * Reads the legacy expo-secure-store value for `key`, or `null` when
   * absent/unreadable. Never rejects.
   */
  static readLegacy(key: string): Promise<string | null>

  /**
   * Removes the legacy expo-secure-store value for `key` (both the
   * keychain-aware pref key and the bare key on Android; the
   * `app:no-auth` Keychain item on iOS). Never rejects. Does not delete
   * the shared AndroidKeyStore alias.
   */
  static deleteLegacy(key: string): Promise<void>
}
