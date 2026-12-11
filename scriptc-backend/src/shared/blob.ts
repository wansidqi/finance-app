import { HttpError } from "./errors";

// Files travel as base64 strings in JSON and are stored via shared/storage.ts
// (legacy rows still hold their bytes in the LONGBLOB data column).
// Capped so the whole upload fits in one MySQL packet (16 MB) once base64-encoded.
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decoded size of a base64 string, without decoding it. Rejects anything that is not base64. */
export function base64Size(field: string, v: unknown): number {
  if (typeof v !== "string" || v.length % 4 !== 0 || !B64_RE.test(v)) {
    throw new HttpError(400, field + " must be a base64 string");
  }
  let pad = 0;
  if (v.endsWith("==")) pad = 2;
  else if (v.endsWith("=")) pad = 1;
  const size = (v.length / 4) * 3 - pad;
  if (size > MAX_FILE_BYTES) throw new HttpError(413, field + " is too large (max 10 MB)");
  return size;
}
