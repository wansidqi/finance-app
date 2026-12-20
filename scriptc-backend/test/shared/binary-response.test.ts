import { beforeAll, describe, expect, test } from "vitest";
import { bytes, Router, startServer } from "../../src/shared/http";

const PORT = 39500 + Math.floor(Math.random() * 300);
const base = "http://127.0.0.1:" + PORT;

describe("raw binary responses over HTTP", () => {
  beforeAll(async () => {
    const app = new Router();
    app.add("GET", "/file", async () => bytes(new Uint8Array([0, 1, 2, 255]), "image/png"));
    await new Promise<void>((resolve) => startServer(app, PORT, resolve));
  });

  test("send the bytes with Content-Type, Content-Length and extra headers", async () => {
    const r = await fetch(base + "/file");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("content-length")).toBe("4");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Array.from(new Uint8Array(await r.arrayBuffer()))).toEqual([0, 1, 2, 255]);
  });
});
