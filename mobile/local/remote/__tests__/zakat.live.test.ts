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
// Server mode must never touch the device database.
jest.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => {
    throw new Error("device SQLite used in server mode");
  },
}));
jest.mock("../../state-location-service", () => ({
  getStoredLocation: async () => ({ state: "selangor", method: "gps", rawRegion: "Selangor", detectedAt: "x" }),
}));

const LIVE = process.env.LIVE_SERVER_URL;
if (LIVE) process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
const d = LIVE ? describe : describe.skip;

import { setDataSource } from "../../data-source";
import { serverPost } from "../../server-api";
import { clearLiveUser, registerLiveUser } from "../../live-auth";
import { getAllCategories, setHaulStart, upsertTracker } from "../../zakat-service";

d("zakat (live server)", () => {
  beforeAll(async () => {
    await registerLiveUser(LIVE, "live-zakat-");
    await setDataSource("server");
  });

  test("end to end through the local service exports", async () => {
    expect(await getAllCategories()).toEqual([]);

    await serverPost("/api/assets", { name: "Live Bank", platform: "LiveBank", category: "CASH", amount: 100000 });
    await serverPost("/api/assets", { name: "Live Gold", platform: "LiveGold", category: "GOLD", amount: 100 });

    const first = await getAllCategories();
    const cash = first.find((e) => e.category === "CASH")!;
    expect(cash).toBeDefined();
    expect(cash.value).toBe(100000);
    expect(typeof cash.nisab).toBe("number");
    expect(cash.nisab_source.kind).toBe("state"); // x-state: selangor came from the stored location
    expect(cash.nisab_reached).toBe(true);
    expect(cash.zakat_due).toBeCloseTo(2500, 5);
    expect(cash.platform_breakdown).toEqual([{ platform: "LiveBank", value: 100000, zakat_due: cash.zakat_due }]);
    expect(cash.user_id).toBeNull();
    expect(cash.is_tracked).toBe(true);
    expect(typeof cash.id).toBe("number");
    expect(cash.haul_start_date).not.toBeNull();
    expect(cash.next_due_date).not.toBeNull();
    expect(cash.next_due_date_hijri).toEqual(expect.any(String));
    expect(["PENDING", "DUE", "OVERDUE"]).toContain(cash.haul_status);

    const gold = first.find((e) => e.category === "GOLD")!;
    expect(gold.nisab_reached).toBe(false);
    expect(gold.zakat_due).toBe(0);
    expect(gold.id).toBeNull(); // no tracker until nisab is first held

    // A payment restarts the haul from that date.
    await upsertTracker({ category: "cash", status: "ACTIVE", last_paid_date: "2026-03-01T00:00:00.000Z" });
    const paid = (await getAllCategories()).find((e) => e.category === "CASH")!;
    expect(paid.last_paid_date).toBe("2026-03-01T00:00:00.000Z");
    expect(paid.last_paid_date_hijri).toEqual(expect.any(String));
    expect(paid.haul_start_date).toBe("2026-03-01T00:00:00.000Z");

    // Haul start alone leaves last paid as it was.
    await setHaulStart("cash", "2026-06-01T00:00:00.000Z");
    const moved = (await getAllCategories()).find((e) => e.category === "CASH")!;
    expect(moved.haul_start_date).toBe("2026-06-01T00:00:00.000Z");
    expect(moved.last_paid_date).toBe("2026-03-01T00:00:00.000Z");

    // setHaulStart on a category with no tracker creates it.
    await setHaulStart("gold", "2026-01-01T00:00:00.000Z");
    const gold2 = (await getAllCategories()).find((e) => e.category === "GOLD")!;
    expect(gold2.id).toEqual(expect.any(Number));
    expect(gold2.haul_start_date).not.toBeNull();
  });
});
