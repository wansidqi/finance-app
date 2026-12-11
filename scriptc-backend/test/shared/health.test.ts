import { beforeAll, describe, expect, test } from "vitest";
import { json, Router, startServer } from "../../src/shared/http";
import { API_VERSION, healthPayload, MIN_CLIENT_API_VERSION } from "../../src/shared/version";

// GET /health is the version advertisement every client (app builds, seed
// scripts) can read without a session. It must stay additive: old clients
// ignore unknown fields, so the new keys must never break them.
const PORT = 39000 + Math.floor(Math.random() * 1000);
const base = "http://127.0.0.1:" + PORT;

describe("healthPayload", () => {
  test("advertises ok/app plus the wire versions, and min never exceeds current", () => {
    expect(healthPayload()).toEqual({
      ok: true,
      app: "finance-server",
      api_version: API_VERSION,
      min_client_api_version: MIN_CLIENT_API_VERSION,
    });
    expect(MIN_CLIENT_API_VERSION).toBeLessThanOrEqual(API_VERSION);
    expect(API_VERSION).toBeGreaterThanOrEqual(1);
  });
});

describe("GET /health over HTTP", () => {
  beforeAll(async () => {
    const app = new Router();
    app.add("GET", "/health", async () => json(healthPayload()));
    await new Promise<void>((resolve) => startServer(app, PORT, resolve));
  });

  test("answers without a session and carries the version fields", async () => {
    const r = await fetch(base + "/health");
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.ok).toBe(true);
    expect(body.app).toBe("finance-server");
    expect(body.api_version).toBe(API_VERSION);
    expect(body.min_client_api_version).toBe(MIN_CLIENT_API_VERSION);
  });
});
