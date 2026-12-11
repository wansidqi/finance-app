jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import {
  completeGoal,
  createGoal,
  deleteGoal,
  getGoalById,
  getGoalSourceOptions,
  getGoals,
  moveGoal,
  reopenGoal,
  updateGoal,
} from "../goals";
import { setServerSession } from "../../server-session";

type Call = { url: string; method: string; body: any };
let calls: Call[];
let responder: (c: Call) => { status?: number; json?: any };

beforeEach(async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv:3000";
  calls = [];
  responder = () => ({ json: {} });
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    const c = { url: url.replace("http://srv:3000", ""), method: init.method, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(c);
    const r = responder(c);
    const status = r.status ?? 200;
    return { status, ok: status < 400, text: async () => (r.json === undefined ? "" : JSON.stringify(r.json)) };
  });
});

const goal = (over: any = {}) => ({
  id: 2, user_id: "u", name: "Trip", icon: null, target_amount: 1000, target_date: null, note: null, folder: null, priority: 0, status: "ACTIVE",
  completed_amount: null, completed_at: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: null,
  sources: [{ id: 7, user_id: "u", goal_id: 2, allocation_id: 4, earmark_amount: null, created_at: "x", allocation_label: "Cash", account_id: 1, account_name: "Maybank", backed: 400, shortfall: 0, missing: false }],
  current: 400, progress: 0.4, shortfall: 0, reached: false, ...over,
});

test("getGoals maps goals and sources to the device shape", async () => {
  responder = () => ({ json: [goal()] });
  const [g] = await getGoals();
  expect(calls[0]).toMatchObject({ url: "/api/goals", method: "GET" });
  expect(g).toEqual({
    id: 2, name: "Trip", icon: null, target_amount: 1000, target_date: null, note: null, folder: null, priority: 0, status: "ACTIVE",
    completed_amount: null, completed_at: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: null,
    sources: [{ id: 7, goal_id: 2, allocation_id: 4, earmark_amount: null, allocation_label: "Cash", account_id: 1, account_name: "Maybank", backed: 400, shortfall: 0, missing: false }],
    current: 400, progress: 0.4, shortfall: 0, reached: false,
  });
});

test("getGoalById: null on 404", async () => {
  responder = () => ({ status: 404, json: { error: "goals not found" } });
  expect(await getGoalById(2)).toBeNull();
  expect(calls[0].url).toBe("/api/goals/2");
});

test("getGoalSourceOptions with and without exclusion", async () => {
  responder = () => ({ json: [{ allocation_id: 4, account_id: 1, account_name: "Maybank", label: "Cash", category: "CASH", value: 500, reserved_by_others: 100, free: 400 }] });
  const o = await getGoalSourceOptions();
  expect(calls[0].url).toBe("/api/goals/source-options");
  expect(o[0]).toEqual({ allocation_id: 4, account_id: 1, account_name: "Maybank", label: "Cash", category: "CASH", value: 500, reserved_by_others: 100, free: 400 });
  await getGoalSourceOptions(2);
  expect(calls[1].url).toBe("/api/goals/2/source-options");
});

test("createGoal / updateGoal / delete", async () => {
  responder = () => ({ status: 201, json: goal() });
  await createGoal({ name: "Trip", target_amount: 1000, sources: [{ allocation_id: 4, earmark_amount: null }] });
  expect(calls[0]).toMatchObject({ url: "/api/goals", method: "POST", body: { name: "Trip", target_amount: 1000, sources: [{ allocation_id: 4, earmark_amount: null }] } });
  responder = () => ({ json: goal() });
  await updateGoal(2, { name: "Trip 2", sources: [] });
  expect(calls[1]).toMatchObject({ url: "/api/goals/2", method: "PATCH", body: { name: "Trip 2", sources: [] } });
  responder = () => ({ status: 404, json: { error: "goals not found" } });
  await expect(updateGoal(2, { name: "x" })).rejects.toThrow("goal not found");
  responder = () => ({ status: 204 });
  await deleteGoal(2);
  expect(calls[3]).toMatchObject({ url: "/api/goals/2", method: "DELETE" });
});

test("complete / reopen / move", async () => {
  responder = () => ({ json: goal({ status: "COMPLETED", completed_amount: 400, completed_at: "t", sources: [] }) });
  const g = await completeGoal(2);
  expect(calls[0]).toMatchObject({ url: "/api/goals/2/complete", method: "POST" });
  expect(g).toMatchObject({ status: "COMPLETED", completed_amount: 400, sources: [] });
  responder = () => ({ json: goal() });
  await reopenGoal(2);
  expect(calls[1]).toMatchObject({ url: "/api/goals/2/reopen", method: "POST" });
  responder = () => ({ json: [] });
  await moveGoal(2, -1);
  expect(calls[2]).toMatchObject({ url: "/api/goals/2/move", method: "POST", body: { direction: -1 } });
  responder = () => ({ status: 404, json: { error: "goals not found" } });
  await expect(completeGoal(9)).rejects.toThrow("goal not found");
});
