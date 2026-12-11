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

import { payLiability } from "../../commitment-payment";
import { isServerMode, setDataSource } from "../../data-source";
import { applyLiabilityMatch, canUndoLiabilityMatch, undoLiabilityMatch } from "../../liability-matching";
import { createLiability, deleteLiability, getAllLiabilities, getLiabilityById, updateLiability } from "../../liability-service";
import { canUnsettle, previousFieldsOf, resettleLiability, settleLiability, unsettleLiability } from "../../liability-settlement";
import { getAllReminders, getReminderById } from "../../reminder-service";
import { serverDelete, serverGet, serverPatch, serverPost } from "../../server-api";
import { clearLiveUser, registerLiveUser } from "../../live-auth";

const LIVE = process.env.LIVE_SERVER_URL;
const suite = LIVE ? describe : describe.skip;

suite("liabilities against the live server (through the local service exports)", () => {
  let assetId = 0;
  let line = 0;
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-liabilities-");
    await setDataSource("server");
    expect(isServerMode()).toBe(true);
    assetId = (await serverPost("/api/assets", { name: "Bank", category: "CASH", amount: 5000 })).id;
    line = (await serverGet<any[]>("/api/assets/allocations"))[0].id;
  });
  afterAll(async () => {
    await setDataSource("device");
  });

  const balanceOf = async (id: number) => (await getLiabilityById(id))!.total_balance;

  test("crud with a linked reminder, pause on payoff, delete", async () => {
    const due = new Date(Date.now() + 5 * 86400000).toISOString();
    const l = await createLiability({ name: "Car loan", category: "debt", total_balance: 1000, monthly_payment: 300, reminder_due_date: due });
    expect(l).toMatchObject({ name: "Car loan", category: "debt", total_balance: 1000, monthly_payment: 300, remaining_month: 4, status: "ACTIVE", reminder_status: "ACTIVE" });
    expect(l.reminder_id).toEqual(expect.any(Number));
    expect(l.reminder_due_date).toBeTruthy();
    expect((await getReminderById(l.reminder_id as number))?.name).toBe("Car loan Payment");

    expect((await getAllLiabilities()).map((x) => x.id)).toContain(l.id);
    const renamed = await updateLiability(l.id, { name: "Car loan 2", monthly_payment: 250, pay_from_asset_id: assetId });
    expect(renamed).toMatchObject({ name: "Car loan 2", monthly_payment: 250, remaining_month: 4, pay_from_asset_id: assetId });
    await expect(updateLiability(999999, { name: "x" })).rejects.toThrow("liability not found");

    const moved = await updateLiability(l.id, { reminder_due_date: new Date(Date.now() + 20 * 86400000).toISOString() });
    expect(moved?.reminder_id).toBe(l.reminder_id);

    const off = await updateLiability(l.id, { status: "INACTIVE" });
    expect(off?.status).toBe("INACTIVE");
    expect((await getReminderById(l.reminder_id as number))?.status).toBe("PAUSED");
    expect((await getAllLiabilities()).map((x) => x.id)).not.toContain(l.id);
    expect((await getLiabilityById(l.id))?.reminder_status).toBe("PAUSED");

    const noReminder = await updateLiability(l.id, { status: "ACTIVE", reminder_due_date: null });
    expect(noReminder).toMatchObject({ reminder_id: null, reminder_due_date: null, reminder_status: null });
    expect(await getReminderById(l.reminder_id as number)).toBeNull();

    await deleteLiability(l.id);
    expect(await getLiabilityById(l.id)).toBeNull();
    expect(await getAllReminders()).toEqual([]);
  });

  test("Pay now, edit/delete of the payment re-settles, no-op settlement helpers", async () => {
    const l = await createLiability({ name: "Loan", category: "debt", total_balance: 1000, monthly_payment: 300 });
    const t = await payLiability(l.id, { amount: 300, assetId });
    expect(t).toMatchObject({ type: "expense", amount: 300, category: "debt", description: "Loan", liability_id: l.id, allocation_id: line });
    const after = (await getLiabilityById(l.id))!;
    expect(after.total_balance).toBe(700);
    expect(after.pay_from_asset_id).toBe(assetId);
    expect(await canUnsettle(t.id)).toBe(true);
    expect(await previousFieldsOf(t.id)).toBeNull();

    // device-side orchestration helpers must not apply a payment a second time
    await settleLiability(after, 50, new Date().toISOString(), t.id);
    expect(await unsettleLiability(t.id)).toBeNull();
    await resettleLiability(t.id, 10, new Date().toISOString());
    expect(await balanceOf(l.id)).toBe(700);

    await serverPatch(`/api/transactions/${t.id}`, { amount: 400 });
    expect(await balanceOf(l.id)).toBe(600);
    await serverDelete(`/api/transactions/${t.id}`);
    expect(await balanceOf(l.id)).toBe(1000);
    expect(await canUnsettle(t.id)).toBe(false);

    await expect(payLiability(l.id, { amount: 0, assetId })).rejects.toThrow("amount must be greater than zero");
    await expect(payLiability(999999, { amount: 5, assetId })).rejects.toThrow("commitment not found");

    // paying it all off closes the debt
    const t2 = await payLiability(l.id, { amount: 1000, assetId });
    expect(await getAllLiabilities()).toEqual([]);
    expect((await getLiabilityById(l.id))).toMatchObject({ status: "INACTIVE", total_balance: 0 });
    await serverDelete(`/api/transactions/${t2.id}`);
    expect(await getLiabilityById(l.id)).toMatchObject({ status: "ACTIVE", total_balance: 1000 });
  });

  test("count an existing expense toward a commitment, then undo", async () => {
    const l = await createLiability({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 800 });
    const debt = await createLiability({ name: "PTPTN", category: "debt", total_balance: 500, monthly_payment: 100 });
    const exp = await serverPost("/api/transactions", { type: "expense", amount: 100, description: "coffee", category: "food", allocation_id: line });

    expect(await canUndoLiabilityMatch(exp.id)).toBe(false);
    const matched = await applyLiabilityMatch(exp.id, debt.id);
    expect(matched).toMatchObject({ id: exp.id, category: "debt", description: "PTPTN", liability_id: debt.id });
    expect(await balanceOf(debt.id)).toBe(400);
    expect(await canUndoLiabilityMatch(exp.id)).toBe(true);
    expect(await previousFieldsOf(exp.id)).toEqual({ category: "food", description: "coffee" });
    await expect(applyLiabilityMatch(exp.id, l.id)).rejects.toThrow("already counted toward a commitment");
    await expect(applyLiabilityMatch(999999, l.id)).rejects.toThrow("transaction not found");

    const undone = await undoLiabilityMatch(exp.id);
    expect(undone).toMatchObject({ category: "food", description: "coffee", liability_id: null });
    expect(await balanceOf(debt.id)).toBe(500);
    await expect(undoLiabilityMatch(exp.id)).rejects.toThrow("this payment was logged before it could be undone");

    const rentMatch = await applyLiabilityMatch(exp.id, l.id);
    expect(rentMatch).toMatchObject({ category: "bills", description: "Rent" });
    expect(await balanceOf(l.id)).toBe(0);
  });
});
