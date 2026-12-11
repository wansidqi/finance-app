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
import { serverGet, serverPost } from "../../server-api";
import { clearLiveUser, registerLiveUser } from "../../live-auth";
import { addReceipt } from "../../receipt-service";
import { applySyncDiffs, dismissPendingDiffs, getSyncState, runAndRecordSyncCheck, shouldRunScheduledCheck, checkForUpdates } from "../../lhdn-relief-sync-service";
import { getCapsForYear, getReliefSummary, getReliefTransactions, updateCap } from "../../tax-relief-service";
import { DEFAULT_TAX_RELIEF_CAPS, TAX_RELIEF_CATEGORIES } from "@/interface/tax-relief";

d("tax relief + LHDN sync (live server)", () => {
  const YEAR = 2026;
  beforeAll(async () => {
    await registerLiveUser(LIVE, "live-tax-relief-");
    await setDataSource("server");
  });

  test("caps, summary and export transactions", async () => {
    const caps = await getCapsForYear(YEAR);
    expect(caps.map((c) => c.category_key)).toEqual(TAX_RELIEF_CATEGORIES);
    for (const c of caps) expect(c).toEqual({ assessment_year: YEAR, category_key: c.category_key, cap_amount: DEFAULT_TAX_RELIEF_CAPS[c.category_key] });

    await updateCap(YEAR, "prs", 3000);
    await updateCap(YEAR, "lifestyle", 3000);
    expect((await getCapsForYear(YEAR)).find((c) => c.category_key === "lifestyle")!.cap_amount).toBe(3000);

    const acct = await serverPost("/api/assets", { name: "Relief Bank", platform: "B", category: "CASH", amount: 10000 });
    const alloc = (await serverGet("/api/assets/" + acct.id + "/allocations"))[0];
    const tx = await serverPost("/api/transactions", {
      type: "expense", amount: 3500, occurred_at: "2026-03-01T00:00:00.000Z", description: "PRS top-up",
      category: "CASH", allocation_id: alloc.id, tax_relief_category: "prs", assessment_year: YEAR,
    });
    await serverPost("/api/transactions", {
      type: "expense", amount: 100, occurred_at: "2026-04-01T00:00:00.000Z", note: "book",
      category: "CASH", allocation_id: alloc.id, tax_relief_category: "lifestyle", assessment_year: YEAR,
    });

    const summary = await getReliefSummary(YEAR);
    expect(summary).toHaveLength(TAX_RELIEF_CATEGORIES.length);
    expect(summary.find((s) => s.category_key === "prs")).toEqual({
      category_key: "prs", label: "PRS & Deferred Annuity", claimed: 3500, cap: 3000, remaining: 0, over_cap: true,
    });
    expect(summary.find((s) => s.category_key === "lifestyle")).toMatchObject({ claimed: 100, cap: 3000, remaining: 2900, over_cap: false });
    expect(summary.find((s) => s.category_key === "sspn")).toMatchObject({ claimed: 0, over_cap: false });

    await addReceipt({ transaction_id: tx.id, file_name: "r.png", mime_type: "image/png", bytes: new Uint8Array([1, 2, 3]) });
    const rows = await getReliefTransactions(YEAR);
    expect(rows).toHaveLength(2);
    const prs = rows.find((r) => r.category_key === "prs")!;
    expect(prs).toMatchObject({ id: tx.id, amount: 3500, description: "PRS top-up", category_label: "PRS & Deferred Annuity", receipt_count: 1 });
    expect(rows.find((r) => r.category_key === "lifestyle")).toMatchObject({ note: "book", description: null, receipt_count: 0 });
    expect(await getReliefTransactions(2025)).toEqual([]);
  });

  test("LHDN sync state, check, apply and dismiss", async () => {
    const fresh = await getSyncState();
    expect(fresh).toEqual({ lastCheckedAt: null, pendingDiffs: [], unmatched: [], lastError: null });
    expect(await shouldRunScheduledCheck()).toBe(true);

    const result = await runAndRecordSyncCheck(YEAR); // needs the server to reach hasil.gov.my; a failure is recorded, not thrown
    expect(result.checked_at).toEqual(expect.any(String));
    expect(Array.isArray(result.diffs)).toBe(true);
    const state = await getSyncState();
    expect(state.lastCheckedAt).toBe(result.checked_at);
    if (state.lastError === null) {
      expect(state.pendingDiffs).toEqual(result.diffs);
      expect(await shouldRunScheduledCheck()).toBe(false);
      if (result.diffs.length > 0) {
        const diff = result.diffs[0];
        await applySyncDiffs(YEAR, [diff.category_key]);
        const cap = (await getCapsForYear(YEAR)).find((c) => c.category_key === diff.category_key)!;
        expect(cap.cap_amount).toBe(diff.scraped_amount);
        expect((await getSyncState()).pendingDiffs.find((p) => p.category_key === diff.category_key)).toBeUndefined();
      }
      expect((await checkForUpdates(YEAR)).checked_at).toEqual(expect.any(String));
    }
    await dismissPendingDiffs();
    expect((await getSyncState()).pendingDiffs).toEqual([]);
    await applySyncDiffs(YEAR, []); // nothing pending: a no-op, not an error
  });
});
