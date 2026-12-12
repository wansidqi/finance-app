import { beforeAll, describe, expect, test } from "vitest";
import { TEST_GOOGLE_CLIENT_ID, installGoogleStub, registerGoogleUser } from "./google-stub";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

d("device registry and reminder owner election", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let query: typeof import("../../src/shared/db").query;
  let tokenA = "";
  let userA = "";
  let tokenB = "";
  let userB = "";
  const stamp = Date.now();
  // Lexicographic order matches registration order, so created_at ties (same ms) are stable.
  const d1 = `dev-a-${stamp}`;
  const d2 = `dev-b-${stamp}`;
  const d3 = `dev-c-${stamp}`;

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const { HttpError } = await import("../../src/shared/errors");
    return api.handle(method, path, headers, body === undefined ? "" : JSON.stringify(body)).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    });
  }

  type ListBody = {
    ownerDeviceId: string | null;
    devices: { deviceId: string; deviceName: string | null; createdAt: string; lastSeenAt: string; isOwner: boolean }[];
  };

  async function list(token: string): Promise<ListBody> {
    const r = await call("GET", "/devices", undefined, token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as ListBody;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    installGoogleStub();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    query = (await import("../../src/shared/db")).query;
    (await import("../../src/shared/config")).config.googleClientId = TEST_GOOGLE_CLIENT_ID;

    const a = await registerGoogleUser(call, `devices-a-${stamp}@example.com`);
    tokenA = a.token;
    userA = a.user.id;
    const b = await registerGoogleUser(call, `devices-b-${stamp}@example.com`);
    tokenB = b.token;
    userB = b.user.id;
  });

  let createdAt1 = "";
  let lastSeen1 = "";

  test("a user with no devices has an empty list and no owner", async () => {
    expect(await list(tokenA)).toEqual({ ownerDeviceId: null, devices: [] });
    expect(await list(tokenB)).toEqual({ ownerDeviceId: null, devices: [] });
  });

  test("registering the first device makes it the owner and returns the list shape", async () => {
    const r = await call("POST", "/devices/register", { deviceId: d1, deviceName: "  Phone A  " }, tokenA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const body = r.body as ListBody;
    expect(body.ownerDeviceId).toBe(d1);
    expect(body.devices).toHaveLength(1);
    const dev = body.devices[0];
    expect(dev.deviceId).toBe(d1);
    expect(dev.deviceName).toBe("Phone A"); // trimmed
    expect(dev.createdAt).toMatch(ISO_RE);
    expect(dev.lastSeenAt).toMatch(ISO_RE);
    expect(dev.isOwner).toBe(true);
    createdAt1 = dev.createdAt;
    lastSeen1 = dev.lastSeenAt;
  });

  test("GET lists devices without touching last_seen_at", async () => {
    const body = await list(tokenA);
    expect(body.devices[0].lastSeenAt).toBe(lastSeen1);
    expect(body.devices[0].createdAt).toBe(createdAt1);
  });

  test("registering a second device keeps the first as owner", async () => {
    const r = await call("POST", "/devices/register", { deviceId: d2, deviceName: "Tablet A" }, tokenA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const body = r.body as ListBody;
    expect(body.ownerDeviceId).toBe(d1);
    expect(body.devices.map((x) => x.deviceId)).toEqual([d1, d2]);
    expect(body.devices.map((x) => x.isOwner)).toEqual([true, false]);
    expect(body.devices[1].deviceName).toBe("Tablet A");
  });

  test("re-registering touches last_seen_at, preserves name when omitted, updates it when given, keeps created order", async () => {
    // Backdate last_seen so the touch is observable even within the same millisecond.
    await query("UPDATE user_devices SET last_seen_at = NOW(3) - INTERVAL 1 HOUR WHERE user_id = ? AND device_id = ?", [userA, d1]);
    const rows = (await query("SELECT last_seen_at FROM user_devices WHERE user_id = ? AND device_id = ?", [userA, d1])) as { last_seen_at: string }[];
    const backdated = Date.parse(rows[0].last_seen_at.replace(" ", "T") + "Z");

    const untouched = await call("POST", "/devices/register", { deviceId: d1 }, tokenA);
    expect(untouched.status, JSON.stringify(untouched.body)).toBe(200);
    let body = untouched.body as ListBody;
    expect(body.ownerDeviceId).toBe(d1);
    expect(body.devices.map((x) => x.deviceId)).toEqual([d1, d2]);
    expect(body.devices[0].deviceName).toBe("Phone A"); // preserved when omitted
    expect(body.devices[0].createdAt).toBe(createdAt1); // unchanged
    expect(Date.parse(body.devices[0].lastSeenAt)).toBeGreaterThan(backdated);

    const renamed = await call("POST", "/devices/register", { deviceId: d1, deviceName: "  Phone A2 " }, tokenA);
    body = renamed.body as ListBody;
    expect(body.devices[0].deviceName).toBe("Phone A2");
    expect(body.devices[0].createdAt).toBe(createdAt1);
    expect(body.ownerDeviceId).toBe(d1);
    expect(body.devices.map((x) => x.isOwner)).toEqual([true, false]);
  });

  test("a device not seen for 8 days stops being owner; the next active device takes over", async () => {
    await query("UPDATE user_devices SET last_seen_at = NOW(3) - INTERVAL 8 DAY WHERE user_id = ? AND device_id = ?", [userA, d1]);
    const body = await list(tokenA);
    expect(body.ownerDeviceId).toBe(d2);
    // The stale device stays in the list, it just cannot own.
    expect(body.devices.map((x) => x.deviceId)).toEqual([d1, d2]);
    expect(body.devices.map((x) => x.isOwner)).toEqual([false, true]);
  });

  test("registering a third device while the first is stale makes the second the owner still", async () => {
    const r = await call("POST", "/devices/register", { deviceId: d3 }, tokenA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const body = r.body as ListBody;
    expect(body.ownerDeviceId).toBe(d2);
    expect(body.devices.map((x) => x.deviceId)).toEqual([d1, d2, d3]);
    expect(body.devices.map((x) => x.isOwner)).toEqual([false, true, false]);
    expect(body.devices[2].deviceName).toBeNull();
  });

  test("unregistering the owner hands ownership to the next oldest active device", async () => {
    const r = await call("POST", "/devices/unregister", { deviceId: d2 }, tokenA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ removed: true });

    const body = await list(tokenA);
    expect(body.ownerDeviceId).toBe(d3);
    expect(body.devices.map((x) => x.deviceId)).toEqual([d1, d3]);
    expect(body.devices.map((x) => x.isOwner)).toEqual([false, true]);
  });

  test("unregistering an unknown device is idempotent, not an error", async () => {
    const again = await call("POST", "/devices/unregister", { deviceId: d2 }, tokenA);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ removed: false });

    const unknown = await call("POST", "/devices/unregister", { deviceId: `dev-nope-${stamp}` }, tokenA);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ removed: false });
    expect((await list(tokenA)).ownerDeviceId).toBe(d3);
  });

  test("validation: missing, empty, non-string or oversize deviceId is 400", async () => {
    expect((await call("POST", "/devices/register", {}, tokenA)).status).toBe(400);
    expect((await call("POST", "/devices/register", { deviceId: "" }, tokenA)).status).toBe(400);
    expect((await call("POST", "/devices/register", { deviceId: "   " }, tokenA)).status).toBe(400);
    expect((await call("POST", "/devices/register", { deviceId: 42 }, tokenA)).status).toBe(400);
    expect((await call("POST", "/devices/register", { deviceId: "x".repeat(65) }, tokenA)).status).toBe(400);
    expect((await call("POST", "/devices/register", { deviceId: `dev-ok-${stamp}`, deviceName: "n".repeat(256) }, tokenA)).status).toBe(400);
    expect((await call("POST", "/devices/unregister", {}, tokenA)).status).toBe(400);
    // Nothing was registered by the rejected calls above.
    expect((await list(tokenA)).devices.map((x) => x.deviceId)).toEqual([d1, d3]);
  });

  test("unauthenticated register, list and unregister are 401", async () => {
    expect((await call("POST", "/devices/register", { deviceId: d1 })).status).toBe(401);
    expect((await call("GET", "/devices")).status).toBe(401);
    expect((await call("POST", "/devices/unregister", { deviceId: d1 })).status).toBe(401);
    expect((await call("GET", "/devices", undefined, "made-up")).status).toBe(401);
  });

  test("isolation: B's devices never appear in A's list, affect A's owner, or delete A's rows", async () => {
    // Same deviceId string as A's first device: uniqueness is per user, so this must work for B.
    const reg = await call("POST", "/devices/register", { deviceId: d1, deviceName: "B-SECRET-PHONE" }, tokenB);
    expect(reg.status, JSON.stringify(reg.body)).toBe(200);
    const bList = reg.body as ListBody;
    expect(bList.ownerDeviceId).toBe(d1);
    expect(bList.devices).toHaveLength(1);
    expect(bList.devices[0].deviceName).toBe("B-SECRET-PHONE");

    // A is untouched: same devices, same owner, no leak of B's name.
    const aList = await list(tokenA);
    expect(aList.ownerDeviceId).toBe(d3);
    expect(aList.devices.map((x) => x.deviceId)).toEqual([d1, d3]);
    expect(JSON.stringify(aList)).not.toContain("B-SECRET-PHONE");
    expect(aList.devices[0].deviceName).toBe("Phone A2");

    // B unregistering A's device id (d3, which B does not own) removes nothing of A's.
    const del = await call("POST", "/devices/unregister", { deviceId: d3 }, tokenB);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ removed: false });
    expect((await list(tokenA)).devices.map((x) => x.deviceId)).toEqual([d1, d3]);
    expect((await list(tokenB)).devices.map((x) => x.deviceId)).toEqual([d1]);
    expect(userB).not.toBe(userA);
  });

  test("when no device was seen within 7 days the owner is null but devices are still listed", async () => {
    await query("UPDATE user_devices SET last_seen_at = NOW(3) - INTERVAL 8 DAY WHERE user_id = ?", [userB]);
    const body = await list(tokenB);
    expect(body.ownerDeviceId).toBeNull();
    expect(body.devices).toHaveLength(1);
    expect(body.devices[0].isOwner).toBe(false);
  });
});
