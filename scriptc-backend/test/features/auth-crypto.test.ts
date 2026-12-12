import { describe, expect, test } from "vitest";
import { newSessionToken, newUserId, sha256Hex } from "../../src/features/auth/auth.crypto";

// Password hashing left with the email/password auth it served; what remains
// is session-token minting and hashing for the Google-only flow.
describe("auth crypto", () => {
  test("session keys are long and unique", () => {
    const a = newSessionToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newSessionToken()).not.toBe(a);
  });

  test("sha256Hex matches the known digest", () => {
    expect(sha256Hex("x")).toBe("2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881");
  });

  test("user ids are prefixed and unique", () => {
    const a = newUserId();
    expect(a).toMatch(/^u_[A-Za-z0-9_-]{16}$/);
    expect(newUserId()).not.toBe(a);
  });
});
