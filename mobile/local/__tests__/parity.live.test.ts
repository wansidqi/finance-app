/**
 * Device/server parity: ONE scenario of everyday operations is run through the app's own
 * service functions twice, first on the phone's SQLite (in memory), then in server mode against
 * a live backend. The two snapshots (balances, ledger, commitments, goals, tax relief, zakat,
 * reports) must be equal to the cent. Differences listed in KNOWN_DIFFERENCES are the ones we
 * have chosen to live with; anything else is a bug on one side.
 *
 * Runs only against a live server (a throwaway database, started with AUTH_DEV_USER_HEADER=1):
 *   LIVE_SERVER_URL=http://127.0.0.1:3055 npx jest local/__tests__/parity.live.test.ts
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  return {
    openDatabaseAsync: async () => ({
      execAsync: async (sql: string) => {
        db.exec(sql);
      },
      getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
      getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
      runAsync: async (sql: string, ...params: any[]) => {
        const info = db.prepare(sql).run(...params);
        return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
      },
    }),
  };
});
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
jest.mock("../nisab", () => ({ pricePerGram: async () => 300 }));
// Both sides must see the same nisab, or "reached" differs for a reason that is not a bug.
jest.mock("../nisab-resolver", () => ({
  resolveNisab: async () => ({ nisabRM: 1000, source: { kind: "unavailable" } }),
}));
jest.mock("../state-location-service", () => ({
  getStoredLocation: async () => ({ state: "selangor", method: "gps", rawRegion: "Selangor", detectedAt: "x" }),
}));

import { setDataSource } from "../data-source";
import { serverGet, setServerUserId } from "../server-api";
import { addAllocation, adjustAllocationBalance, createAsset, getAllAssets, getAllocations, moveBetweenAllocations, setAccountTotal } from "../asset-service";
import { payLiability } from "../commitment-payment";
import { createGoal, getGoals } from "../goal-service";
import { createLiability, getAllLiabilities } from "../liability-service";
import { buildMonthReport, zakatPaidInYear } from "../report";
import { getReliefSummary } from "../tax-relief-service";
import { createTransaction, deleteTransaction, getAllTransactions, updateTransaction } from "../transaction-service";
import { getAllCategories } from "../zakat-service";
import { getDb } from "../db";

const LIVE = process.env.LIVE_SERVER_URL;
const suite = LIVE ? describe : describe.skip;

const AT = (day: number) => new Date(Date.UTC(2026, 11, day, 12)).toISOString();

/** Differences we have decided to keep. Each is removed from both snapshots before comparing. */
const KNOWN_DIFFERENCES = {
  /** Hijri dates: the server uses a tabular estimate, the phone a calendar calculation (can be a day apart). */
  hijri: ["next_due_date_hijri", "last_paid_date_hijri"],
};

const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (KNOWN_DIFFERENCES.hijri.includes(k) ? undefined : x)));

async function scenario() {
  const bank = await createAsset({ name: "Bank", platform: "MaybankX", category: "CASH", amount: 1000.1 });
  const save = await createAsset({ name: "Savings", platform: "TabungX", category: "CASH", amount: 2500.35 });
  const bankLine = (await getAllocations(bank.id))[0];
  const saveLine = (await getAllocations(save.id))[0];
  // Big enough to be over nisab on both sides, with cents so 2.5% needs rounding.
  await createAsset({ name: "Fixed deposit", platform: "BankY", category: "CASH", amount: 200000.37 });
  const extra = await addAllocation({ asset_id: bank.id, label: "Pocket", category: "CASH", amount: 0.3, is_zakatable: true, is_mine: true });

  // Ledger: many small amounts (float noise), an income, a transfer, an edit and a delete.
  for (let i = 0; i < 10; i++) await createTransaction({ type: "expense", amount: 0.1, category: "food", description: "Snack " + i, allocation_id: bankLine.id, occurred_at: AT(5) });
  await createTransaction({ type: "income", amount: 1234.56, category: "salary", description: "Pay", allocation_id: bankLine.id, occurred_at: AT(1) });
  const t99 = await createTransaction({ type: "expense", amount: 99.99, category: "transport", description: "Fuel", allocation_id: bankLine.id, occurred_at: AT(6) });
  await createTransaction({ type: "transfer", amount: 100.1, description: "Top up", allocation_id: bankLine.id, to_allocation_id: saveLine.id, occurred_at: AT(7) });
  await updateTransaction(t99.id, { amount: 101.01 });
  const gone = await createTransaction({ type: "expense", amount: 12.34, category: "food", description: "Oops", allocation_id: bankLine.id, occurred_at: AT(8) });
  await deleteTransaction(gone.id);
  await createTransaction({ type: "expense", amount: 300.1, category: "zakat", description: "Fitrah", allocation_id: saveLine.id, occurred_at: AT(9) });

  // Account operations.
  for (let i = 0; i < 10; i++) await adjustAllocationBalance(extra.id, 0.1);
  await setAccountTotal(save.id, 2000.55, saveLine.id);
  await moveBetweenAllocations(bankLine.id, extra.id, 50.05);

  // Commitments: Pay now, twice and then more than is left.
  const loan = await createLiability({ name: "Car loan", category: "debt", total_balance: 1000.3, monthly_payment: 300.1 });
  await payLiability(loan.id, { amount: 300.1, assetId: bank.id, paidAt: AT(10) });
  await payLiability(loan.id, { amount: 300.1, assetId: bank.id, paidAt: AT(11) });
  await payLiability(loan.id, { amount: 500, assetId: bank.id, paidAt: AT(12) });

  // Goal backed by a line.
  await createGoal({ name: "Trip", target_amount: 3000.2, sources: [{ allocation_id: saveLine.id, earmark_amount: 1500.05 }] });

  // Tax relief: three small claims in one category.
  for (const amount of [0.1, 0.2, 1999.9]) {
    await createTransaction({ type: "expense", amount, category: "other", description: "Book", tax_relief_category: "lifestyle", assessment_year: 2026, allocation_id: bankLine.id, occurred_at: AT(13) });
  }

  const accounts = await getAllAssets();
  const out: Record<string, unknown> = {};
  out.accounts = [];
  for (const a of accounts.sort((x, y) => x.name.localeCompare(y.name))) {
    const lines = (await getAllocations(a.id)).map((l) => ({ label: l.label, amount: l.amount }));
    (out.accounts as unknown[]).push({ name: a.name, lines });
  }
  const txns = await getAllTransactions();
  out.ledger = txns
    .map((t) => ({ type: t.type, amount: t.amount, category: t.category, description: t.description, at: t.occurred_at.slice(0, 10) }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.description!.localeCompare(b.description!) || a.amount - b.amount);
  out.liabilities = (await getAllLiabilities()).map((l) => ({ name: l.name, total_balance: l.total_balance, monthly_payment: l.monthly_payment, remaining_month: l.remaining_month }));
  out.goals = (await getGoals()).map((g) => ({ name: g.name, target_amount: g.target_amount, progress: (g as any).progress, saved: (g as any).saved }));
  out.relief = (await getReliefSummary(2026)).filter((r) => r.claimed > 0);
  out.zakat = (await getAllCategories()).map((z) => ({ category: z.category, value: z.value, zakat_due: z.zakat_due, nisab_reached: z.nisab_reached, platform_breakdown: z.platform_breakdown }));
  // Reports as the app builds them (over whichever side's transactions).
  const report = buildMonthReport(txns, { year: 2026, month: 11 });
  out.report = { expenses: report.expenses, income: report.income, savings: report.savings };
  out.zakatPaid = zakatPaidInYear(txns, 2026);
  return out;
}

suite("device and server give the same answers (same scenario, same service functions)", () => {
  let device: any;
  let server: any;
  let serverReport: any;

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await setDataSource("device");
    await getDb();
    device = strip(await scenario());

    setServerUserId("parity-" + Date.now());
    await setDataSource("server");
    server = strip(await scenario());
    serverReport = await serverGet<any>("/api/reports/month/2026-12-05");
    if (process.env.PARITY_DUMP) console.log(JSON.stringify({ device, server }, null, 1));
  }, 120000);
  afterAll(async () => {
    await setDataSource("device");
  });

  for (const key of ["accounts", "ledger", "liabilities", "goals", "relief", "zakat", "report", "zakatPaid"]) {
    test(key, () => {
      expect(server[key]).toEqual(device[key]);
    });
  }

  test("the server's own report endpoint agrees with the phone's report", () => {
    expect(serverReport.expenses.total).toBe(device.report.expenses.total);
    expect(serverReport.income.total).toBe(device.report.income.total);
    expect(serverReport.savings).toEqual(device.report.savings);
    expect(serverReport.expenses.slices.map((s: any) => [s.key, s.amount])).toEqual(device.report.expenses.slices.map((s: any) => [s.key, s.amount]));
  });
});
