package com.margelo.nitro.app.legacysecurestore

import android.content.Context
import android.util.Base64
import com.margelo.nitro.core.NullType
import com.margelo.nitro.core.Promise
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Reads/deletes values written by expo-secure-store on Android:
 * SharedPreferences file "SecureStore", key `key_v1-<logicalKey>`
 * (fallback: bare logical key), value JSON
 * `{ct, iv, tlen, scheme: "aes", keystoreAlias, requireAuthentication}`.
 *
 * Crypto (verified against expo-secure-store 15 `AESEncryptor.kt`):
 * encrypt does `cipher.doFinal(plaintext)` and Base64-encodes the
 * result with NO_WRAP — JCE AES-GCM `doFinal` output is
 * ciphertext||tag, so the stored `ct` already includes the GCM tag.
 * Decrypt is therefore just `Cipher` DECRYPT with
 * `GCMParameterSpec(tlen, ivBytes)` over the decoded ct bytes; JCE
 * consumes and verifies the trailing tag. No manual tag split.
 *
 * Key alias: expo derives the extended alias from the keychain service
 * (default `key_v1`): `AES/GCM/NoPadding:key_v1:keystoreUnauthenticated`
 * (or `...:keystoreAuthenticated` when requireAuthentication was set;
 * this app never sets it). The stored `keystoreAlias` JSON property is
 * the bare service in current expo versions (older builds wrote a full
 * alias), and pre-suffix builds used the bare
 * `AES/GCM/NoPadding:key_v1` alias — so candidates are tried in order
 * and a wrong alias simply fails GCM verification. Hybrid ("esk"/RSA)
 * items are not supported and read as null.
 *
 * Every failure path resolves null / swallows: migration must never
 * break the nitro read that triggered it.
 */
class HybridLegacySecureStore : HybridLegacySecureStoreSpec() {

  companion object : HybridLegacySecureStoreSpec.Companion {
    private const val PREFS_NAME = "SecureStore"
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val DEFAULT_KEYCHAIN_SERVICE = "key_v1"
    private const val AES_CIPHER = "AES/GCM/NoPadding"
    private const val UNAUTHENTICATED_SUFFIX = "keystoreUnauthenticated"
    private const val AUTHENTICATED_SUFFIX = "keystoreAuthenticated"
    private const val MIN_GCM_TAG_LENGTH_BITS = 96

    // Set by LegacySecureStoreModule (the NitroActivityInitializer) before
    // JavaScript starts. Always the application context.
    @Volatile
    private var appContext: Context? = null

    internal fun initialize(context: Context) {
      appContext = context.applicationContext
    }

    override fun readLegacy(key: String): Promise<Variant_NullType_String> =
      Promise.parallel {
        val value = try {
          readLegacyBlocking(key)
        } catch (_: Throwable) {
          null
        }
        if (value != null) {
          Variant_NullType_String.create(value)
        } else {
          Variant_NullType_String.create(NullType.NULL)
        }
      }

    override fun deleteLegacy(key: String): Promise<Unit> =
      Promise.parallel {
        try {
          deleteLegacyBlocking(key)
        } catch (_: Throwable) {
          // Best-effort: the nitro value is already written by the time
          // JS calls this, so a leftover legacy entry is harmless.
        }
        Unit
      }

    private fun prefs(): android.content.SharedPreferences? =
      appContext?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun prefKeyFor(key: String) = "$DEFAULT_KEYCHAIN_SERVICE-$key"

    private fun readLegacyBlocking(key: String): String? {
      val prefs = prefs() ?: return null
      val encryptedItemString =
        prefs.getString(prefKeyFor(key), null) ?: prefs.getString(key, null) ?: return null
      val item = JSONObject(encryptedItemString)
      if (item.optString("scheme") != "aes") return null

      val ciphertextBytes = Base64.decode(item.getString("ct"), Base64.DEFAULT)
      val ivBytes = Base64.decode(item.getString("iv"), Base64.DEFAULT)
      val tagLength = item.getInt("tlen")
      if (tagLength < MIN_GCM_TAG_LENGTH_BITS) return null
      val requireAuthentication = item.optBoolean("requireAuthentication", false)

      val candidates = mutableListOf<String>()
      val extendedAlias = "$AES_CIPHER:$DEFAULT_KEYCHAIN_SERVICE:" +
        if (requireAuthentication) AUTHENTICATED_SUFFIX else UNAUTHENTICATED_SUFFIX
      candidates.add(extendedAlias)
      // Stored alias: a full alias in older builds, the bare service in
      // current ones (already covered by the extended candidate above).
      val storedAlias = item.optString("keystoreAlias")
      if (storedAlias.contains(":")) candidates.add(storedAlias)
      // Pre-suffix legacy alias (expo's getLegacyKeyEntry path).
      candidates.add("$AES_CIPHER:$DEFAULT_KEYCHAIN_SERVICE")

      val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER)
      keyStore.load(null)
      for (alias in candidates.distinct()) {
        if (!keyStore.containsAlias(alias)) continue
        val entry = keyStore.getEntry(alias, null) as? KeyStore.SecretKeyEntry ?: continue
        try {
          val cipher = Cipher.getInstance(AES_CIPHER)
          cipher.init(
            Cipher.DECRYPT_MODE,
            entry.secretKey,
            GCMParameterSpec(tagLength, ivBytes),
          )
          // ct already includes the trailing GCM tag (see class doc).
          return String(cipher.doFinal(ciphertextBytes), StandardCharsets.UTF_8)
        } catch (_: Throwable) {
          // Wrong alias / invalidated key / authenticated key needing
          // user presence: try the next candidate, else null.
        }
      }
      return null
    }

    private fun deleteLegacyBlocking(key: String) {
      val prefs = prefs() ?: return
      // One commit for both keys, mirroring expo's deleteItemImpl.
      // The shared Keystore alias is deliberately kept: it decrypts the
      // remaining keys, and orphaned key material is harmless once all
      // entries are migrated.
      prefs.edit()
        .remove(prefKeyFor(key))
        .remove(key)
        .commit()
    }
  }
}
