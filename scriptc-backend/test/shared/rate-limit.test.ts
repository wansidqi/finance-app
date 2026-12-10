import { describe, expect, test } from "vitest";
import { RateLimiter } from "../../src/shared/rate-limit";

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
