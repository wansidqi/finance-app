/**
 * Tests the pure HTML parser against a fixture shaped like the real
 * hasil.gov.my/en/individu/pelepasan-cukai/ markup (verified against the live
 * page's YA2025 listing), plus the sync-state mirror read via the same
 * real-SQLite-via-node:sqlite mock used by the other local service tests.
 *
 * Phase 2b chunk 4: checkForUpdates/runAndRecordSyncCheck/applySyncDiffs/
 * dismissPendingDiffs are remote-only passthroughs — the scrape, diff and
 * recording now happen server-side (covered by scriptc-backend tax-relief
 * integration tests and local/remote/__tests__/lhdn-relief-sync.test.ts).
 * Signed-in + seeded with an unreachable server, shouldRunScheduledCheck
 * exercises the mirror fallback.
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");

  const facade = {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getAllAsync: async (sql: string, ...params: any[]) => {
      return db.prepare(sql).all(...params);
    },
    getFirstAsync: async (sql: string, ...params: any[]) => {
      return db.prepare(sql).get(...params) ?? null;
    },
    runAsync: async (sql: string, ...params: any[]) => {
      const info = db.prepare(sql).run(...params);
      return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
    },
  };

  return {
    openDatabaseAsync: async () => ({
      ...facade,
      withExclusiveTransactionAsync: async (task: (txn: typeof facade) => Promise<void>) => {
        await task(facade);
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
let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

import { DEFAULT_TAX_RELIEF_CAPS } from "@/interface/tax-relief";
import { parseReliefAmounts, shouldRunScheduledCheck } from "../lhdn-relief-sync-service";
import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
});

// Trimmed stand-in for the real page's relief table — same wording/structure
// the scraper's anchors were built against, just without the surrounding
// chrome that isn't relevant to parsing.
const FIXTURE_HTML = `
<table>
<tr><td>Individual and dependent relatives</td><td>9,000</td></tr>
<tr><td>Purchase or subscription of books / journals / magazines / newspapers / other similar publications (Not banned reading materials)</td><td>2,500 (Restricted)</td></tr>
<tr><td>Purchase of sports equipment for any sports activity as defined under the Sports Development Act 1997</td><td>1,000 (Restricted)</td></tr>
<tr><td>Medical expenses on: 1. Serious diseases for self, spouse or child 2. Fertility treatment for self or spouse</td><td>10,000 (Restricted)</td></tr>
<tr><td>Expenses for parents and grandparents: 1. Medical treatment, dental treatment, special needs and carer expenses</td><td>8,000 (Restricted)</td></tr>
<tr><td>Education fees (Self): 1. Other than a degree at masters or doctorate level</td><td>7,000 (Restricted)</td></tr>
<tr><td>Life insurance and EPF: 1. Mandatory contributions to approved schemes or voluntary contributions to EPF</td><td>7,000 (Restricted)</td></tr>
<tr><td>Deferred Annuity and Private Retirement Scheme (PRS)</td><td>3,000 (Restricted)</td></tr>
<tr><td>Net deposit in Skim Simpanan Pendidikan Nasional (Net deposit is the total deposit in 2025 MINUS total withdrawal in 2025)</td><td>8,000 (Restricted)</td></tr>
<tr><td>Purchase of basic supporting equipment for disabled self, spouse, child or parent</td><td>6,000 (Restricted)</td></tr>
<tr><td>Purchase of breastfeeding equipment for own use for a child aged 2 years and below (Deduction allowed once in every TWO (2) years of assessment)</td><td>1,000 (Restricted)</td></tr>
<tr><td>Child care fees to a registered child care centre / kindergarten for a child aged 6 years and below</td><td>3,000 (Restricted)</td></tr>
<tr><td>Expenses on charging facilities for Electric Vehicle and domestic food waste composting machine (Not for business use)</td><td>2,500 (Restricted)</td></tr>
</table>
`;

describe("parseReliefAmounts", () => {
  test("extracts every category from page markup matching the current defaults", () => {
    const parsed = parseReliefAmounts(FIXTURE_HTML);
    expect(parsed).toEqual(DEFAULT_TAX_RELIEF_CAPS);
  });

  test("silently skips a category whose anchor text is missing, rather than guessing", () => {
    const withoutSspn = FIXTURE_HTML.replace(
      /<tr><td>Net deposit in Skim Simpanan Pendidikan Nasional.*?<\/tr>/s,
      "",
    );
    const parsed = parseReliefAmounts(withoutSspn);
    expect(parsed.sspn).toBeUndefined();
    expect(parsed.lifestyle).toBe(2500);
  });

  test("doesn't mistake an enumeration marker (no thousands separator) for the amount", () => {
    const parsed = parseReliefAmounts(FIXTURE_HTML);
    // The medical_self_spouse_child row's amount sits after two "1."/"2." markers —
    // it must land on 10,000, not on a stray single digit.
    expect(parsed.medical_self_spouse_child).toBe(10000);
  });
});

describe("lhdn sync state (real SQLite via node:sqlite)", () => {
  test("shouldRunScheduledCheck is true before any check has ever run", async () => {
    expect(await shouldRunScheduledCheck()).toBe(true);
  });

});