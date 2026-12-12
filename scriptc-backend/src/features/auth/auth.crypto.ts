import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, URL-safe. Given to the app once; only its hash is stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Short random id for a new user. */
export function newUserId(): string {
  return "u_" + randomBytes(12).toString("base64url");
}
