import { beforeAll, describe, expect, test } from "vitest";
import { bodyLimitFor, json, Router, startServer } from "../../src/shared/http";
import { config } from "../../src/shared/config";

// A real HTTP server on a spare port with one echo route, so the limit is checked on the wire
// (declared Content-Length, and a streamed body that declares nothing).
const PORT = 38000 + Math.floor(Math.random() * 1000);
const base = "http://127.0.0.1:" + PORT;
const MB = 1024 * 1024;

describe("bodyLimitFor", () => {
  test("file routes get the large limit, everything else the small one", () => {
    expect(bodyLimitFor("/api/receipts", 1, 2)).toBe(2);
    expect(bodyLimitFor("/api/receipts/5", 1, 2)).toBe(2);
    expect(bodyLimitFor("/api/vault", 1, 2)).toBe(2);
    expect(bodyLimitFor("/api/vault/9", 1, 2)).toBe(2);
    expect(bodyLimitFor("/api/transactions", 1, 2)).toBe(1);
    expect(bodyLimitFor("/api/import", 1, 2)).toBe(1);
    expect(bodyLimitFor("/api/receiptsX", 1, 2)).toBe(1);
    expect(bodyLimitFor("/api/%72eceipts", 1, 2)).toBe(1); // encoded lookalike never gets more
  });
});

describe("request body limit over HTTP", () => {
  beforeAll(async () => {
    const app = new Router();
    app.add("POST", "/api/echo", async (ctx) => json({ bytes: ctx.rawBody.length }));
    app.add("POST", "/api/receipts", async (ctx) => json({ bytes: ctx.rawBody.length }));
    await new Promise<void>((resolve) => startServer(app, PORT, resolve));
  });

  const post = (path: string, body: string | ReadableStream<Uint8Array>, extra: Record<string, string> = { authorization: "Bearer x" }) =>
    fetch(base + path, { method: "POST", body, headers: { "content-type": "application/json", ...extra }, ...(typeof body === "string" ? {} : { duplex: "half" }) } as RequestInit);

  const stream = (bytes: number): ReadableStream<Uint8Array> => {
    const piece = new Uint8Array(64 * 1024).fill(97);
    let sent = 0;
    return new ReadableStream({
      pull(controller) {
        if (sent >= bytes) return controller.close();
        controller.enqueue(piece);
        sent += piece.length;
      },
    });
  };

  test("defaults: 4 MB for JSON, 14 MB for the file routes", () => {
    expect(config.maxBodyBytes).toBe(4 * MB);
    expect(config.maxFileBodyBytes).toBe(14 * MB);
  });

  test("a normal body passes", async () => {
    const r = await post("/api/echo", JSON.stringify({ a: "x".repeat(1000) }));
    expect(r.status).toBe(200);
  });

  test("over the limit by Content-Length is 413 without being read", async () => {
    const r = await post("/api/echo", "a".repeat(5 * MB));
    expect(r.status).toBe(413);
    expect((await r.json()).error).toMatch(/too large/);
  });

  test("over the limit with no Content-Length (streamed) is 413 too", async () => {
    const r = await post("/api/echo", stream(6 * MB));
    expect(r.status).toBe(413);
  });

  test("the file routes take a body the ordinary routes refuse, up to their own limit", async () => {
    expect((await post("/api/receipts", "a".repeat(5 * MB))).status).toBe(200);
    expect((await post("/api/receipts", "a".repeat(15 * MB))).status).toBe(413);
  });

  test("a file upload without a session key is refused (401) before the body is read", async () => {
    const r = await post("/api/receipts", "a".repeat(5 * MB), {});
    expect(r.status).toBe(401);
  });

  test("the server keeps working after a refused upload", async () => {
    expect((await post("/api/echo", "{}")).status).toBe(200);
  });
});
