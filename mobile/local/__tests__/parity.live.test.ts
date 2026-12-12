/**
 * Device/server parity: ONE scenario of everyday operations is run through the app's own
 * service functions twice, first on the phone's SQLite (in memory), then in server mode against
 * a live backend. The two snapshots (balances, ledger, commitments, goals, tax relief, zakat,
 * reports) must be equal to the cent. Differences listed in KNOWN_DIFFERENCES are the ones we
 * have chosen to live with; anything else is a bug on one side.
 *
 * Runs only against a live server (a throwaway database, started with AUTH_DEV_USER_HEADER=1):
 *   LIVE_SERVER_URL=http://127.0.0.1:3055 npx jest local/__tests__/parity.live.test.ts
 * Run with TZ=Asia/Kuala_Lumpur so the near-midnight grouping case is deterministic.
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

import { cacheSeeded } from "../seed-state-cache";
import { clearServerSession } from "../server-session";
import { serverGet } from "../server-api";
import { registerLiveUser } from "../live-auth";
import { addAllocation, adjustAllocationBalance, createAsset, getAllAssets, getAllocations, moveBetweenAllocations, setAccountTotal } from "../asset-service";
import { payLiability } from "../commitment-payment";
import { createGoal, getGoals } from "../goal-service";
import { createLiability, getAllLiabilities } from "../liability-service";
import { buildMonthReport, zakatPaidInYear } from "../report";
import { getReliefSummary } from "../tax-relief-service";
import { createTransaction, deleteTransaction, getAllTransactions, updateTransaction } from "../transaction-service";
import { getDueRepeats, getRepeats, recordRepeat, repeatTransaction, skipRepeat, stopRepeat, today, updateRepeat } from "../recurring-service";
import { createReminder, getAllReminders } from "../reminder-service";
import { getAllCategories } from "../zakat-service";
import { getDb } from "../db";

const LIVE = process.env.LIVE_SERVER_URL;
const suite = LIVE ? describe : describe.skip;

const AT = (day: number) => new Date(Date.UTC(2026, 11, day, 12)).toISOString();

/** Differences we have decided to keep. Each is removed from both snapshots before comparing. */
const KNOWN_DIFFERENCES = {
  /**
   * Hijri dates: server mode now recomputes these on-device from the Gregorian fields
   * (local/remote/zakat.ts), the same device formatter device mode uses, so they should
   * normally match. The strip stays as a live-only safeguard: if one of the two scenario
   * runs cannot reach JAKIM (falling back to the tabular estimate) while the other can,
   * the strings can still differ by a day; the bounded-drift test below covers that.
   */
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
  // Live-gold line: the device values it at quantity x mocked gram price (300), the server at the stored amount.
  // Big enough to clear the server's real (fallback) nisab too, not just the mocked RM1000 on the device side.
  const gold = await createAsset({ name: "Gold", platform: "PublicGold", category: "GOLD", amount: 100000 });
  await addAllocation({ asset_id: gold.id, label: "10g bar", category: "GOLD", amount: 3000, quantity: 10, use_live_gold_price: true, is_zakatable: true, is_mine: true });
  const wallet = await createAsset({ name: "Wallet", platform: "Cash", category: "CASH", amount: 10.5 });
  const walletLine = (await getAllocations(wallet.id))[0];

  // Ledger: many small amounts (float noise), an income, a transfer, an edit and a delete.
  for (let i = 0; i < 10; i++) await createTransaction({ type: "expense", amount: 0.1, category: "food", description: "Snack " + i, allocation_id: bankLine.id, occurred_at: AT(5) });
  await createTransaction({ type: "income", amount: 1234.56, category: "salary", description: "Pay", allocation_id: bankLine.id, occurred_at: AT(1) });
  const t99 = await createTransaction({ type: "expense", amount: 99.99, category: "transport", description: "Fuel", allocation_id: bankLine.id, occurred_at: AT(6) });
  await createTransaction({ type: "transfer", amount: 100.1, description: "Top up", allocation_id: bankLine.id, to_allocation_id: saveLine.id, occurred_at: AT(7) });
  await updateTransaction(t99.id, { amount: 101.01 });
  const gone = await createTransaction({ type: "expense", amount: 12.34, category: "food", description: "Oops", allocation_id: bankLine.id, occurred_at: AT(8) });
  await deleteTransaction(gone.id);
  await createTransaction({ type: "expense", amount: 300.1, category: "zakat", description: "Fitrah", allocation_id: saveLine.id, occurred_at: AT(9) });
  // Near local midnight: 18:30Z on 30 Nov is 02:30 on 1 Dec at UTC+8, so December grouping differs by timezone handling alone.
  await createTransaction({ type: "expense", amount: 77.77, category: "food", description: "Midnight snack", allocation_id: bankLine.id, occurred_at: "2026-11-30T18:30:00.000Z" });
  // Overdrawn line: spending past the balance drives it negative on both sides.
  await createTransaction({ type: "expense", amount: 25.5, category: "food", description: "Overdrawn", allocation_id: walletLine.id, occurred_at: AT(11) });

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

  // Repeats: record one (moves the balance, advances), skip the next, edit + stop another,
  // then record the stopped one anyway (the device allows it and only advances next_due;
  // the repeat stays STOPPED and out of getRepeats on both sides).
  const rent = await createTransaction({ type: "expense", amount: 50.25, category: "bills", description: "Rent", allocation_id: bankLine.id, occurred_at: AT(3) });
  const rentRepeat = await repeatTransaction(rent, "MONTHLY");
  await recordRepeat(rentRepeat.id);
  await skipRepeat(rentRepeat.id);
  const gym = await createTransaction({ type: "expense", amount: 30, category: "health", description: "Gym", allocation_id: bankLine.id, occurred_at: AT(4) });
  const gymRepeat = await repeatTransaction(gym, "WEEKLY");
  await updateRepeat(gymRepeat.id, { amount: 35.5, frequency: "MONTHLY", next_due: "2027-01-15" });
  await stopRepeat(gymRepeat.id);
  await recordRepeat(gymRepeat.id);

  // Reminders: one due in a few days, one long overdue monthly (both sides roll it forward on listing).
  const soon = new Date();
  soon.setDate(soon.getDate() + 3);
  await createReminder({ name: "Rent soon", next_due_date: today(soon), recurrence: "monthly" });
  await createReminder({ name: "Old subscription", next_due_date: "2026-10-31", recurrence: "monthly" });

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
  out.zakat = (await getAllCategories()).map((z) => ({ category: z.category, value: z.value, zakat_due: z.zakat_due, nisab_reached: z.nisab_reached, platform_breakdown: z.platform_breakdown, next_due_date_hijri: z.next_due_date_hijri }));
  out.repeats = (await getRepeats())
    .map((r) => ({ description: r.description, amount: r.amount, frequency: r.frequency, next_due: r.next_due, day_of_month: r.day_of_month }))
    .sort((a, b) => String(a.description).localeCompare(String(b.description)));
  out.dueRepeats = (await getDueRepeats("2027-03-03")).map((r) => r.description).sort();
  out.reminders = (await getAllReminders())
    .map((r) => ({ name: r.name, next_due_date: r.next_due_date, status: r.status, days_until_due: r.days_until_due, is_overdue: r.is_overdue, is_due_today: r.is_due_today }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Reports as the app builds them (over whichever side's transactions).
  const report = buildMonthReport(txns, { year: 2026, month: 11 });
  out.report = { expenses: report.expenses, income: report.income, savings: report.savings };
  out.zakatPaid = zakatPaidInYear(txns, 2026);
  return out;
}

const HIJRI_MONTHS: Record<string, number> = {
  Muharram: 0, Safar: 1, "Rabi' al-Awwal": 2, "Rabi' al-Akhir": 3, "Jumada al-Awwal": 4, "Jumada al-Akhir": 5,
  Rajab: 6, Rejab: 6, "Sha'ban": 7, Ramadan: 8, Shawwal: 9, "Dhu al-Qi'dah": 10, "Dhu al-Hijjah": 11,
};
/** Approximate ordinal for a "<day> <Month> <year>" Hijri date, good enough to bound drift to a day or two. */
const hijriOrdinal = (s: string): number | null => {
  const m = /^(\d+) (.+) (\d+)H?$/.exec(s.trim());
  if (!m) return null;
  const mon = HIJRI_MONTHS[m[2]];
  return mon === undefined ? null : Number(m[3]) * 354 + mon * 29.53 + Number(m[1]);
};

suite("device and server give the same answers (same scenario, same service functions)", () => {
  let device: any;
  let server: any;
  let deviceRaw: any;
  let serverRaw: any;
  let serverReport: any;

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await clearServerSession();
    await cacheSeeded(false);
    await getDb();
    deviceRaw = await scenario();
    device = strip(deviceRaw);

    await registerLiveUser(LIVE, "parity-");
    await cacheSeeded(true);
    serverRaw = await scenario();
    server = strip(serverRaw);
    serverReport = await serverGet<any>("/api/reports/month/2026-12-05");
    if (process.env.PARITY_DUMP) console.log(JSON.stringify({ device, server }, null, 1));
  }, 120000);
  afterAll(async () => {
    await clearServerSession();
    await cacheSeeded(false);
  });

  for (const key of ["accounts", "ledger", "liabilities", "goals", "relief", "zakat", "report", "zakatPaid", "repeats", "dueRepeats", "reminders"]) {
    test(key, () => {
      expect(server[key]).toEqual(device[key]);
    });
  }

  test("hijri due dates drift by at most a day or two (tabular estimate vs calendar)", () => {
    for (const dz of deviceRaw.zakat) {
      const sz = serverRaw.zakat.find((z: any) => z.category === dz.category);
      if (!dz.next_due_date_hijri || !sz?.next_due_date_hijri) continue;
      const a = hijriOrdinal(dz.next_due_date_hijri);
      const b = hijriOrdinal(sz.next_due_date_hijri);
      if (a === null || b === null) throw new Error(`unparseable hijri date: ${dz.next_due_date_hijri} / ${sz.next_due_date_hijri}`);
      expect(Math.abs(a - b)).toBeLessThanOrEqual(2);
    }
  });

  test("the server's own report endpoint agrees with the phone's report", () => {
    expect(serverReport.expenses.total).toBe(device.report.expenses.total);
    expect(serverReport.income.total).toBe(device.report.income.total);
    expect(serverReport.savings).toEqual(device.report.savings);
    expect(serverReport.expenses.slices.map((s: any) => [s.key, s.amount])).toEqual(device.report.expenses.slices.map((s: any) => [s.key, s.amount]));
  });
});
