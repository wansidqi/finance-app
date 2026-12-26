import { createHash } from "node:crypto";

// In-memory stand-in for the object-storage service (s3.md) used by the
// integration suites. installFakeS3() sets the S3_* env vars (shared/storage.ts
// reads its config once at import, so call this before importing src modules)
// and intercepts fetch for FAKE_S3_BASE only; every other URL (Google tokeninfo
// stub, loopback HTTP suites) passes through to the previous fetch.
//
// The bucket is a module-level Map keyed by object key; rawObject() exposes the
// stored bytes verbatim (ENC1 ciphertext when a store key is set) so tests can
// assert what actually landed in the bucket.

export const FAKE_S3_BASE = "http://s3.test";
export const FAKE_S3_BUCKET = "documents";
export const FAKE_S3_KEY_PREFIX: string = "finance";
export const FAKE_S3_API_KEY = "test-api-key-at-least-16-chars";

const bucket = new Map<string, Buffer>();

function fullKey(key: string): string {
  return FAKE_S3_KEY_PREFIX === "" ? key : FAKE_S3_KEY_PREFIX + "/" + key;
}

export function rawObject(key: string): Buffer | null {
  return bucket.get(fullKey(key)) ?? null;
}

export function clearFakeS3(): void {
  bucket.clear();
}

function jsonError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function etagOf(bytes: Buffer): string {
  return '"' + createHash("sha256").update(bytes).digest("hex") + '"';
}

async function handleS3(url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown }): Promise<Response> {
  const auth = init.headers?.Authorization ?? init.headers?.authorization;
  if (auth !== "Bearer " + FAKE_S3_API_KEY) {
    return jsonError(401, "unauthorized", "Missing or invalid API key.");
  }
  const path = new URL(url).pathname;
  const prefix = "/api/v1/buckets/" + FAKE_S3_BUCKET + "/objects/";
  if (!path.startsWith(prefix)) return jsonError(404, "not_found", "Unknown path.");
  const key = decodeURIComponent(path.slice(prefix.length));
  const method = (init.method ?? "GET").toUpperCase();

  if (method === "PUT") {
    const body = init.body;
    const bytes = body instanceof Uint8Array ? Buffer.from(body) : Buffer.from(String(body ?? ""), "utf8");
    const existed = bucket.has(key);
    bucket.set(key, bytes);
    const now = new Date().toISOString();
    return new Response(
      JSON.stringify({
        object: {
          key,
          size: bytes.length,
          etag: etagOf(bytes),
          contentType: init.headers?.["Content-Type"] ?? "application/octet-stream",
          createdAt: now,
          updatedAt: now,
        },
      }),
      { status: existed ? 200 : 201, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  }

  const bytes = bucket.get(key);
  if (method === "GET" || method === "HEAD") {
    if (!bytes) return jsonError(404, "not_found", "Object '" + key + "' was not found.");
    return new Response(method === "HEAD" ? null : new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(bytes.length),
        etag: etagOf(bytes),
      },
    });
  }

  if (method === "DELETE") {
    if (!bucket.delete(key)) return jsonError(404, "not_found", "Object '" + key + "' was not found.");
    return new Response(null, { status: 204 });
  }

  return jsonError(405, "method_not_allowed", "Method not allowed.");
}

/** Points the backend at the fake bucket and installs the fetch interceptor. Returns a restore function. */
export function installFakeS3(): () => void {
  process.env.S3_BASE_URL = FAKE_S3_BASE;
  process.env.S3_BUCKET = FAKE_S3_BUCKET;
  process.env.S3_KEY_PREFIX = FAKE_S3_KEY_PREFIX;
  process.env.S3_API_KEY = FAKE_S3_API_KEY;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.href : typeof (input as { url?: unknown } | null)?.url === "string" ? (input as { url: string }).url : "";
    if (!url.startsWith(FAKE_S3_BASE)) return original(input as never, init as never);
    return handleS3(url, (init ?? {}) as { method?: string; headers?: Record<string, string>; body?: unknown });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}
