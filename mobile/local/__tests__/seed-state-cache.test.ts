const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => {
    mockStore.set(k, v);
  },
  deleteItemAsync: async (k: string) => {
    mockStore.delete(k);
  },
}));

import { cacheSeeded, getCachedSeeded, shouldShowDataSourceToggle } from "../seed-state-cache";

beforeEach(() => {
  mockStore.clear();
});

test("the last-known seeded flag round-trips and overwrites", async () => {
  await expect(getCachedSeeded()).resolves.toBeNull();
  await cacheSeeded(true);
  await expect(getCachedSeeded()).resolves.toBe(true);
  await cacheSeeded(false);
  await expect(getCachedSeeded()).resolves.toBe(false);
});

test("a corrupt cache entry reads as unknown", async () => {
  mockStore.set("data_seed_state_cache", "not json");
  await expect(getCachedSeeded()).resolves.toBeNull();
  mockStore.set("data_seed_state_cache", JSON.stringify({ seeded: "yes" }));
  await expect(getCachedSeeded()).resolves.toBeNull();
});

test("toggle visibility: seeded never shows it (even offline/unknown local), unseeded only with local data", () => {
  // Seeded (known from cache or server): never, regardless of local data or checks pending.
  expect(shouldShowDataSourceToggle(true, true)).toBe(false);
  expect(shouldShowDataSourceToggle(true, false)).toBe(false);
  expect(shouldShowDataSourceToggle(true, null)).toBe(false);
  // Not seeded + local data present: the choice still matters (pre-seed dataset).
  expect(shouldShowDataSourceToggle(false, true)).toBe(true);
  // Not seeded + no local data: nothing to choose between.
  expect(shouldShowDataSourceToggle(false, false)).toBe(false);
  // Unknown yet: show until the local check lands (never shown for known-seeded).
  expect(shouldShowDataSourceToggle(null, null)).toBe(true);
  expect(shouldShowDataSourceToggle(null, true)).toBe(true);
  expect(shouldShowDataSourceToggle(null, false)).toBe(false);
});
