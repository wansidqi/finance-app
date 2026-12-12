import { afterEach, describe, expect, test } from "vitest";
import { config } from "../../src/shared/config";
import { decryptBytes, decryptText, encryptBytes, encryptText } from "../../src/shared/crypto-box";

const HEX_KEY = "0123456789abcdef".repeat(4); // 64 hex chars = 32 bytes
const OTHER_KEY = "fedcba9876543210".repeat(4);
const prev = config.storeEncryptionKey;

afterEach(() => {
  config.storeEncryptionKey = prev;
});

describe("crypto-box text", () => {
  test("round-trips with a hex key and carries the enc:v1: prefix", () => {
    config.storeEncryptionKey = HEX_KEY;
    const sealed = encryptText("Maybank secret note");
    expect(sealed.startsWith("enc:v1:")).toBe(true);
    expect(sealed).not.toContain("Maybank");
    expect(decryptText(sealed)).toBe("Maybank secret note");
    // Random IV: sealing twice never reuses the ciphertext.
    expect(encryptText("Maybank secret note")).not.toBe(sealed);
    expect(decryptText(encryptText(""))).toBe("");
    expect(decryptText(encryptText("héllo · ✓"))).toBe("héllo · ✓");
  });

  test("round-trips with a base64 key", () => {
    const raw = Buffer.alloc(32, 7);
    config.storeEncryptionKey = raw.toString("base64");
    const sealed = encryptText("base64 keyed");
    expect(decryptText(sealed)).toBe("base64 keyed");
  });

  test("legacy plaintext passes through, with and without a key", () => {
    config.storeEncryptionKey = HEX_KEY;
    expect(decryptText("plain legacy")).toBe("plain legacy");
    config.storeEncryptionKey = "";
    expect(decryptText("plain legacy")).toBe("plain legacy");
    // No key = encryption disabled, byte-identical plaintext (legacy behaviour).
    expect(encryptText("plain legacy")).toBe("plain legacy");
  });

  test("tampering and wrong keys fail loudly", () => {
    config.storeEncryptionKey = HEX_KEY;
    const sealed = encryptText("do not touch");
    const at = 12; // inside the base64 payload, away from any padding bits
    const flipped = sealed.slice(0, at) + (sealed[at] === "A" ? "B" : "A") + sealed.slice(at + 1);
    expect(() => decryptText(flipped)).toThrow(/authentication failed|truncated/);
    config.storeEncryptionKey = OTHER_KEY;
    expect(() => decryptText(sealed)).toThrow(/authentication failed/);
  });

  test("a truncated payload is refused", () => {
    config.storeEncryptionKey = HEX_KEY;
    expect(() => decryptText("enc:v1:aGk=")).toThrow(/truncated/);
  });

  test("sealed values refuse to decrypt without a key; bad keys are refused at first use", () => {
    config.storeEncryptionKey = HEX_KEY;
    const sealed = encryptText("locked");
    config.storeEncryptionKey = "";
    expect(() => decryptText(sealed)).toThrow(/STORE_ENCRYPTION_KEY is not set/);
    config.storeEncryptionKey = "abcd"; // decodes to 3 bytes, not 32
    expect(() => encryptText("x")).toThrow(/STORE_ENCRYPTION_KEY must decode to 32 bytes/);
    expect(() => decryptText(sealed)).toThrow(/STORE_ENCRYPTION_KEY must decode to 32 bytes/);
    config.storeEncryptionKey = "z".repeat(64); // 64 chars but not hex, not 32 base64 bytes either
    expect(() => encryptText("x")).toThrow(/STORE_ENCRYPTION_KEY must decode to 32 bytes/);
  });
});

describe("crypto-box object bytes", () => {
  test("round-trips binary bytes under the ENC1 header", () => {
    config.storeEncryptionKey = HEX_KEY;
    const plain = Buffer.concat([Buffer.from("PDF-MARKER-secret-bytes", "utf8"), Buffer.from([0, 1, 2, 250])]);
    const sealed = encryptBytes(plain);
    expect(sealed.subarray(0, 4).toString("utf8")).toBe("ENC1");
    expect(sealed[4]).toBe(12);
    expect(sealed.includes(plain)).toBe(false);
    expect(decryptBytes(sealed).equals(plain)).toBe(true);
    expect(decryptBytes(encryptBytes(Buffer.alloc(0))).length).toBe(0);
  });

  test("legacy plaintext objects pass through, with and without a key", () => {
    const plain = Buffer.from("legacy file bytes", "utf8");
    config.storeEncryptionKey = HEX_KEY;
    expect(decryptBytes(plain).equals(plain)).toBe(true);
    config.storeEncryptionKey = "";
    expect(encryptBytes(plain).equals(plain)).toBe(true);
    expect(decryptBytes(plain).equals(plain)).toBe(true);
    expect(decryptBytes(Buffer.alloc(0)).length).toBe(0);
  });

  test("sealed objects refuse without a key, under a wrong key, and when tampered", () => {
    config.storeEncryptionKey = HEX_KEY;
    const sealed = encryptBytes(Buffer.from("vault bytes", "utf8"));
    config.storeEncryptionKey = "";
    expect(() => decryptBytes(sealed)).toThrow(/STORE_ENCRYPTION_KEY is not set/);
    config.storeEncryptionKey = OTHER_KEY;
    expect(() => decryptBytes(sealed)).toThrow(/authentication failed/);
    config.storeEncryptionKey = HEX_KEY;
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1] = tampered[tampered.length - 1] ^ 0xff;
    expect(() => decryptBytes(tampered)).toThrow(/authentication failed/);
    const malformed = Buffer.from(sealed);
    malformed[4] = 99;
    expect(() => decryptBytes(malformed)).toThrow(/malformed/);
  });
});
