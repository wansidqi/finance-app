import { beforeAll, describe, expect, test } from "vitest";
import { installFakeS3, rawObject } from "./fake-s3";

// Unit tests for shared/storage.ts against the in-memory fake bucket (no MySQL,
// no network): put/get/delete semantics, ENC1 sealing, and loud failures.
const HEX_KEY = "0123456789abcdef".repeat(4);

describe("object storage (shared/storage.ts)", () => {
  let storage: typeof import("../../src/shared/storage");
  let cfg: typeof import("../../src/shared/config").config;
  const user = "storage-test";

  beforeAll(async () => {
    process.env.STORE_ENCRYPTION_KEY = HEX_KEY;
    installFakeS3();
    cfg = (await import("../../src/shared/config")).config;
    storage = await import("../../src/shared/storage");
  });

  test("put/get round-trips binary bytes; the bucket holds ENC1 ciphertext", async () => {
    const key = storage.newStorageKey(user);
    const payload = Buffer.from([0, 1, 2, 250, 251, 252, 10, 13, 0, 99]);
    await storage.putObject(key, payload);
    const raw = rawObject(key);
    expect(raw).not.toBeNull();
    expect(raw!.subarray(0, 4).toString("utf8")).toBe("ENC1");
    expect(await storage.getObject(key)).toEqual(payload);
  });

  test("text payloads are sealed at rest and plaintext through getObject", async () => {
    const key = storage.newStorageKey(user);
    await storage.putObject(key, Buffer.from("PLAINTEXT-MARKER-6789", "utf8"));
    expect(rawObject(key)?.includes(Buffer.from("PLAINTEXT-MARKER", "utf8"))).toBe(false);
    expect((await storage.getObject(key))?.toString("utf8")).toBe("PLAINTEXT-MARKER-6789");
  });

  test("missing objects read as null; deleting a missing object is a no-op", async () => {
    const key = storage.newStorageKey(user);
    expect(await storage.getObject(key)).toBeNull();
    await expect(storage.deleteObject(key)).resolves.toBeUndefined();
    await expect(storage.deleteObject(null)).resolves.toBeUndefined();
    await expect(storage.deleteObject("")).resolves.toBeUndefined();
  });

  test("delete removes the object", async () => {
    const key = storage.newStorageKey(user);
    await storage.putObject(key, Buffer.from("bye", "utf8"));
    await storage.deleteObject(key);
    expect(await storage.getObject(key)).toBeNull();
    expect(rawObject(key)).toBeNull();
  });

  test("invalid storage keys are rejected before any request", async () => {
    await expect(storage.putObject("../escape", Buffer.from("x"))).rejects.toThrow(/invalid storage key/);
    await expect(storage.getObject("a\\b")).rejects.toThrow(/invalid storage key/);
  });

  test("object-storage errors fail loudly with status and server message", async () => {
    const prev = cfg.s3ApiKey;
    cfg.s3ApiKey = "wrong-key-wrong-key-wrong";
    try {
      const key = storage.newStorageKey(user);
      await expect(storage.putObject(key, Buffer.from("x"))).rejects.toThrow(/object storage PUT failed.*401.*Missing or invalid API key/);
      await expect(storage.getObject(key)).rejects.toThrow(/object storage GET failed.*401/);
      // Deletes stay best-effort: cleanup paths must never mask the real error.
      await expect(storage.deleteObject(key)).resolves.toBeUndefined();
    } finally {
      cfg.s3ApiKey = prev;
    }
  });

  test("missing S3_API_KEY config fails loudly (no filesystem fallback)", async () => {
    const prev = cfg.s3ApiKey;
    cfg.s3ApiKey = "";
    try {
      const key = storage.newStorageKey(user);
      await expect(storage.putObject(key, Buffer.from("x"))).rejects.toThrow(/S3_API_KEY is not set/);
      await expect(storage.getObject(key)).rejects.toThrow(/S3_API_KEY is not set/);
      await expect(storage.deleteObject(key)).resolves.toBeUndefined();
    } finally {
      cfg.s3ApiKey = prev;
    }
  });

  test("with no store key, objects are stored plaintext; sealed objects refuse to read", async () => {
    const sealedKey = storage.newStorageKey(user);
    await storage.putObject(sealedKey, Buffer.from("sealed", "utf8"));
    const prev = cfg.storeEncryptionKey;
    cfg.storeEncryptionKey = "";
    try {
      const plainKey = storage.newStorageKey(user);
      await storage.putObject(plainKey, Buffer.from("plain object", "utf8"));
      expect(rawObject(plainKey)?.toString("utf8")).toBe("plain object");
      expect((await storage.getObject(plainKey))?.toString("utf8")).toBe("plain object");
      await expect(storage.getObject(sealedKey)).rejects.toThrow(/STORE_ENCRYPTION_KEY is not set/);
    } finally {
      cfg.storeEncryptionKey = prev;
    }
    expect((await storage.getObject(sealedKey))?.toString("utf8")).toBe("sealed");
  });
});
