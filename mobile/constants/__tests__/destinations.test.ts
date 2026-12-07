import { DEFAULT_DOCK_SLOTS, normalizeDockSlots, parseDockSlots } from "../destinations";

describe("parseDockSlots", () => {
  it("falls back to the default for missing or malformed JSON", () => {
    expect(parseDockSlots(null)).toEqual(DEFAULT_DOCK_SLOTS);
    expect(parseDockSlots("not json")).toEqual(DEFAULT_DOCK_SLOTS);
    expect(parseDockSlots('{"a":1}')).toEqual(DEFAULT_DOCK_SLOTS);
  });

  it("keeps a valid arrangement in order", () => {
    expect(parseDockSlots('["goals","home","zakat"]')).toEqual(["goals", "home", "zakat"]);
  });

  it("rejects duplicates, unknown ids and the wrong count", () => {
    expect(normalizeDockSlots(["home", "home", "zakat"])).toEqual(DEFAULT_DOCK_SLOTS);
    expect(normalizeDockSlots(["home", "nope", "zakat"])).toEqual(DEFAULT_DOCK_SLOTS);
    expect(normalizeDockSlots(["home", "zakat"])).toEqual(DEFAULT_DOCK_SLOTS);
  });

  it("returns a copy, not the shared default", () => {
    expect(parseDockSlots(null)).not.toBe(DEFAULT_DOCK_SLOTS);
  });
});
