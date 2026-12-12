import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { config } from "./config";

// AES-256-GCM encryption at rest for stored file bytes and selected text columns.
// Text values are "enc:v1:" + base64(iv(12) || ciphertext || tag(16)); object bytes
// are "ENC1" + iv-length byte + iv || ciphertext || tag(16). Values without the
// prefix/magic are legacy plaintext and pass through unchanged, so enabling the
// key never breaks rows/files written before it was set (and with no key set,
// encryption is disabled entirely and everything stays plaintext).
const TEXT_PREFIX = "enc:v1:";
const OBJECT_MAGIC = Buffer.from("ENC1", "utf8");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEX64_RE = /^[0-9a-fA-F]{64}$/;

function decodedKey(): Buffer | null {
  const raw = (config.storeEncryptionKey ?? "").trim();
  if (raw === "") return null;
  const buf = HEX64_RE.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error("STORE_ENCRYPTION_KEY must decode to 32 bytes (64 hex characters or base64; generate with: openssl rand -hex 32)");
  }
  return buf;
}

/**
 * Per-purpose subkeys derived from the one escrowed master secret (HMAC-SHA256
 * with a domain label): columns and objects never share a key, so either domain
 * could rotate independently later. Memoised per master-key string (tests swap
 * keys; production sets one).
 */
type Subkeys = { columns: Buffer; objects: Buffer };
const subkeyCache = new Map<string, Subkeys>();

function subkeys(): Subkeys | null {
  const master = decodedKey();
  if (master === null) return null;
  const raw = (config.storeEncryptionKey ?? "").trim();
  let hit = subkeyCache.get(raw);
  if (!hit) {
    hit = {
      columns: createHmac("sha256", master).update("finance-notifier/columns-v1").digest(),
      objects: createHmac("sha256", master).update("finance-notifier/objects-v1").digest(),
    };
    subkeyCache.set(raw, hit);
  }
  return hit;
}

function requireSubkey(which: keyof Subkeys): Buffer {
  const keys = subkeys();
  if (keys === null) {
    throw new Error("encrypted data found but STORE_ENCRYPTION_KEY is not set; set it to the key the data was encrypted with");
  }
  return keys[which];
}

function encryptWith(key: Buffer, plain: Buffer): { iv: Buffer; ct: Buffer; tag: Buffer } {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv, ct, tag: cipher.getAuthTag() };
}

function decryptWith(key: Buffer, iv: Buffer, ct: Buffer, tag: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/** Encrypts a text value when a store key is set; returns it unchanged otherwise. */
export function encryptText(plain: string): string {
  const keys = subkeys();
  if (keys === null) return plain;
  const { iv, ct, tag } = encryptWith(keys.columns, Buffer.from(plain, "utf8"));
  return TEXT_PREFIX + Buffer.concat([iv, ct, tag]).toString("base64");
}

/** Decrypts an "enc:v1:" value; legacy plaintext passes through unchanged. */
export function decryptText(value: string): string {
  if (!value.startsWith(TEXT_PREFIX)) return value;
  const key = requireSubkey("columns");
  const payload = Buffer.from(value.slice(TEXT_PREFIX.length), "base64");
  if (payload.length < IV_BYTES + TAG_BYTES) {
    throw new Error("failed to decrypt stored value: ciphertext is truncated");
  }
  try {
    const pt = decryptWith(key, payload.subarray(0, IV_BYTES), payload.subarray(IV_BYTES, payload.length - TAG_BYTES), payload.subarray(payload.length - TAG_BYTES));
    return pt.toString("utf8");
  } catch {
    throw new Error("failed to decrypt stored value (authentication failed; STORE_ENCRYPTION_KEY may have changed)");
  }
}

/** Encrypts object bytes when a store key is set; returns them unchanged otherwise. */
export function encryptBytes(bytes: Buffer): Buffer {
  const keys = subkeys();
  if (keys === null) return bytes;
  const { iv, ct, tag } = encryptWith(keys.objects, bytes);
  return Buffer.concat([OBJECT_MAGIC, Buffer.from([iv.length]), iv, ct, tag]);
}

/** Decrypts ENC1-wrapped object bytes; legacy plaintext objects pass through unchanged. */
export function decryptBytes(bytes: Buffer): Buffer {
  if (bytes.length < 5 || bytes.subarray(0, 4).toString("utf8") !== "ENC1") return bytes;
  const ivLen = bytes[4];
  if (ivLen !== IV_BYTES || bytes.length < 5 + ivLen + TAG_BYTES) {
    throw new Error("failed to decrypt stored object: ENC1 header is malformed");
  }
  const key = requireSubkey("objects");
  try {
    return decryptWith(key, bytes.subarray(5, 5 + ivLen), bytes.subarray(5 + ivLen, bytes.length - TAG_BYTES), bytes.subarray(bytes.length - TAG_BYTES));
  } catch {
    throw new Error("failed to decrypt stored object (authentication failed; STORE_ENCRYPTION_KEY may have changed)");
  }
}
