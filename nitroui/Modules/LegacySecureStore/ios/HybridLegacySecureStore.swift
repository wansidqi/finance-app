internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import Security

/// Reads/deletes values written by expo-secure-store on iOS: Keychain
/// generic-password items with service `app:no-auth`, account and
/// generic both the logical key's UTF-8 bytes, value UTF-8 data
/// (mirrors expo-secure-store's `query(with:requireAuthentication:false)`
/// — the default this app always used).
///
/// Every failure resolves null / is swallowed: migration must never
/// break the nitro-keychain read that triggered it. Not built on a Mac
/// yet — first-build risk noted in MIGRATION_PLAN.
final class HybridLegacySecureStore: HybridLegacySecureStoreSpec {
  private static let service = "app:no-auth"

  // No kSecAttrSynchronizable in the query: expo created items without
  // it, and a query that omits the attribute matches items either way,
  // while setting it could miss the legacy items.
  private static func baseQuery(key: String) -> [String: Any] {
    let encodedKey = Data(key.utf8)
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrGeneric as String: encodedKey,
      kSecAttrAccount as String: encodedKey,
    ]
  }

  static func readLegacy(key: String) throws -> any Promise<Variant_NullType_String> {
    let promise = Promise___LegacySecureStore__Variant_NullType_String_cxx.pending()
    let value = readLegacyValue(key: key)
    if let value {
      promise.resolve(result: .second(value))
    } else {
      promise.resolve(result: .first(NullType.null))
    }
    return promise
  }

  static func deleteLegacy(key: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    _ = SecItemDelete(baseQuery(key: key) as CFDictionary)
    promise.resolve(result: ())
    return promise
  }

  private static func readLegacyValue(key: String) -> String? {
    var query = baseQuery(key: key)
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    query[kSecReturnData as String] = kCFBooleanTrue

    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    guard status == errSecSuccess, let data = item as? Data else {
      return nil
    }
    return String(data: data, encoding: .utf8)
  }
}
