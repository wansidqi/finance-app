/**
 * expo-crypto subset used by the app (`randomUUID`, `getRandomBytesAsync`),
 * backed by the JS global Crypto when the NitroUI Hermes runtime provides
 * it. Math.random fallback keeps tests/tooling alive but is NOT suitable
 * for the backup-encryption key — verify on device that `crypto.getRandomValues`
 * exists; if not, replace with a small native module (phase 4).
 */

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.getRandomValues === "function") {
    c.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

export function randomUUID(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getRandomBytesAsync(length: number): Promise<Uint8Array> {
  return randomBytes(length);
}
