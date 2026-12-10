import { describe, expect, test } from "vitest";
import { hashPassword, newLoginCode, newSessionToken, sha256Hex, verifyPassword } from "../../src/features/auth/auth.crypto";

describe("auth crypto", () => {
  test("a password verifies against its own hash only", () => {
    const h = hashPassword("correct horse");
    expect(h.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(verifyPassword("correct horse", h)).toBe(true);
    expect(verifyPassword("correct horsE", h)).toBe(false);
    expect(hashPassword("correct horse")).not.toBe(h); // fresh salt each time
  });

  test("a malformed stored hash never verifies", () => {
    expect(verifyPassword("x", "")).toBe(false);
    expect(verifyPassword("x", "plain$text")).toBe(false);
    expect(verifyPassword("x", "scrypt$16384$8$1$00$")).toBe(false);
  });

  test("session keys are long and unique; codes are six digits", () => {
    const a = newSessionToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newSessionToken()).not.toBe(a);
    for (let i = 0; i < 50; i++) expect(newLoginCode()).toMatch(/^\d{6}$/);
    expect(sha256Hex("x")).toBe("2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881");
  });
});
