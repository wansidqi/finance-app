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
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { isServerMode, setDataSource } from "../../data-source";
import { completeGoal, createGoal, deleteGoal, getGoalById, getGoalSourceOptions, getGoals, moveGoal, reopenGoal, updateGoal } from "../../goal-service";
import { serverGet, serverPost } from "../../server-api";
import { clearLiveUser, registerLiveUser } from "../../live-auth";

const LIVE = process.env.LIVE_SERVER_URL;
const suite = LIVE ? describe : describe.skip;

suite("goals against the live server (through the local service exports)", () => {
  let alloc = 0;
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-goals-");
    await setDataSource("server");
    expect(isServerMode()).toBe(true);
    await serverPost("/api/assets", { name: "Bank", category: "CASH", amount: 1000 });
    alloc = (await serverGet<any[]>("/api/assets/allocations"))[0].id;
  });
  afterAll(async () => {
    await setDataSource("device");
  });

  test("goal lifecycle", async () => {
    const trip = await createGoal({ name: "  Trip ", icon: "airplane", target_amount: 2000, target_date: "2027-06-01", note: "n", sources: [{ allocation_id: alloc, earmark_amount: 600 }] });
    expect(trip).toMatchObject({ name: "Trip", icon: "airplane", target_amount: 2000, status: "ACTIVE", priority: 0, current: 600, shortfall: 0, reached: false, progress: 0.3 });
    expect(trip.sources[0]).toMatchObject({ allocation_id: alloc, earmark_amount: 600, backed: 600, missing: false, account_name: "Bank" });

    const car = await createGoal({ name: "Car", target_amount: 500, sources: [{ allocation_id: alloc, earmark_amount: null }] });
    expect(car.priority).toBe(1);
    expect(car.current).toBe(400);

    expect((await getGoals()).map((g) => g.name)).toEqual(["Trip", "Car"]);
    expect((await getGoalById(car.id))?.name).toBe("Car");
    expect(await getGoalById(999999)).toBeNull();

    const opts = await getGoalSourceOptions();
    expect(opts).toHaveLength(1);
    expect(opts[0]).toMatchObject({ allocation_id: alloc, value: 1000, reserved_by_others: 600, free: 400 });
    expect((await getGoalSourceOptions(trip.id))[0]).toMatchObject({ reserved_by_others: 0, free: 1000 });

    await moveGoal(car.id, -1);
    expect((await getGoals()).map((g) => g.name)).toEqual(["Car", "Trip"]);
    await moveGoal(car.id, -1); // already first: no-op
    expect((await getGoals()).map((g) => g.name)).toEqual(["Car", "Trip"]);

    const edited = await updateGoal(trip.id, { name: "Trip 2", sources: [{ allocation_id: alloc, earmark_amount: 300 }] });
    expect(edited).toMatchObject({ name: "Trip 2", current: 300 });
    await expect(updateGoal(999999, { name: "x" })).rejects.toThrow("goal not found");
    await expect(updateGoal(trip.id, { name: "  " })).rejects.toThrow("goal name is required");
    await expect(createGoal({ name: "Bad", target_amount: 0, sources: [] })).rejects.toThrow("goal target must be more than 0");

    const done = await completeGoal(trip.id);
    expect(done).toMatchObject({ status: "COMPLETED", completed_amount: 300, sources: [], current: 300 });
    expect(done.completed_at).toEqual(expect.any(String));
    await expect(updateGoal(trip.id, { sources: [] })).rejects.toThrow("a completed goal has no sources; reopen it first");
    expect((await getGoals()).map((g) => g.name)).toEqual(["Car", "Trip 2"]);

    const reopened = await reopenGoal(trip.id);
    expect(reopened).toMatchObject({ status: "ACTIVE", completed_amount: null, completed_at: null, sources: [], priority: 1 });

    await deleteGoal(car.id);
    await deleteGoal(trip.id);
    expect(await getGoals()).toEqual([]);
  });
});
