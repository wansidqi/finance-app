import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

// Password hashing with scrypt (memory-hard). Stored as scrypt$N$r$p$saltHex$hashHex so the
// cost can be raised later without breaking existing hashes.
const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 32;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_LEN, { N, r: R, p: P });
  return ["scrypt", String(N), String(R), String(P), salt.toString("hex"), hash.toString("hex")].join("$");
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], "hex");
  const expected = Buffer.from(parts[5], "hex");
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || expected.length === 0) return false;
  const actual = scryptSync(password, salt, expected.length, { N: n, r, p });
  return timingSafeEqual(actual, expected);
}

/** A dummy hash so a login for an unknown email costs the same time as a real one. */
export const DUMMY_PASSWORD_HASH = hashPassword("not-a-real-password");

/** 32 random bytes, URL-safe. Given to the app once; only its hash is stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Six digits, leading zeros kept. */
export function newLoginCode(): string {
  return String(randomInt(0, 1000000)).padStart(6, "0");
}

/** Short random id for a new user. */
export function newUserId(): string {
  return "u_" + randomBytes(12).toString("base64url");
}
