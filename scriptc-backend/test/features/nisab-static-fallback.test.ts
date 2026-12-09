import { describe, expect, test } from "vitest";
import { STATIC_NISAB_FALLBACK, getStaticFallbackFor } from "../../src/features/nisab/nisab.static-fallback";
import { STATE_KEYS } from "../../src/features/nisab/nisab.states";

describe("static nisab fallback", () => {
  test("covers exactly the 14 jurisdictions, once each, with sane figures", () => {
    expect(STATIC_NISAB_FALLBACK.map((r) => r.state).sort()).toEqual([...STATE_KEYS].sort());
    for (const r of STATIC_NISAB_FALLBACK) {
      expect(r.nisabRM).toBeGreaterThan(20000);
      expect(r.nisabRM).toBeLessThan(60000);
      expect(r.zakatAgency).not.toBe("");
    }
  });
  test("only Perlis and Sarawak have no source page", () => {
    expect(STATIC_NISAB_FALLBACK.filter((r) => r.sourceUrl === null).map((r) => r.state).sort()).toEqual(["perlis", "sarawak"]);
  });
  test("lookup", () => {
    expect(getStaticFallbackFor("johor")?.nisabRM).toBe(45825.48);
    expect(getStaticFallbackFor("atlantis")).toBeNull();
  });
});
