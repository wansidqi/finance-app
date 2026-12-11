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

import { cacheSeeded, getCachedSeeded } from "../seed-state-cache";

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
