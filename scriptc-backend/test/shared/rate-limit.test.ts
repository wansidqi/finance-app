import { describe, expect, test } from "vitest";
import { clientAddress, RateLimiter } from "../../src/shared/rate-limit";

const req = (headers: Record<string, string | string[] | undefined>, remoteAddress?: string) => ({ headers, socket: { remoteAddress } });

describe("RateLimiter", () => {
  test("allows max hits per window, then says how long to wait", () => {
    const rl = new RateLimiter(3, 60000);
    expect(rl.hit("a", 0)).toBe(0);
    expect(rl.hit("a", 1000)).toBe(0);
    expect(rl.hit("a", 2000)).toBe(0);
    expect(rl.hit("a", 3000)).toBe(57);
  });

  test("keys are separate and the window resets", () => {
    const rl = new RateLimiter(1, 1000);
    expect(rl.hit("a", 0)).toBe(0);
    expect(rl.hit("a", 10)).toBeGreaterThan(0);
    expect(rl.hit("b", 10)).toBe(0);
    expect(rl.hit("a", 1000)).toBe(0);
  });
});

describe("clientAddress", () => {
  test("uses the socket address without a trusted proxy", () => {
    expect(clientAddress(req({ "x-forwarded-for": "1.2.3.4" }, "5.6.7.8"), false)).toBe("5.6.7.8");
    expect(clientAddress(req({}, undefined), false)).toBe("unknown");
  });

  test("with a trusted proxy uses the last forwarded entry", () => {
    expect(clientAddress(req({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }, "9.9.9.9"), true)).toBe("5.6.7.8");
    expect(clientAddress(req({ "x-forwarded-for": ["1.2.3.4, 5.6.7.8"] }, "9.9.9.9"), true)).toBe("5.6.7.8");
    expect(clientAddress(req({}, "9.9.9.9"), true)).toBe("9.9.9.9");
  });
});
