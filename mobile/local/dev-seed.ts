// TEMPORARY dev-only seed data for assets and liabilities, and a wipe. Remove this file and
// components/dev/seed-button.tsx + wipe-button.tsx (plus their usage in components/asset/index.tsx) when no longer needed.
import { AssetCategory } from "@/interface/asset";
import { LiabilityInterface } from "@/interface/liability";
import { addAllocation, createAsset } from "./asset-service";
import { getDb } from "./db";
import { createLiability } from "./liability-service";

const SEED_NOTE = "[seed]";

type SeedAllocation = {
  label?: string;
  category: AssetCategory;
  amount?: number;
  quantity?: number;
  unit?: string;
  cost_basis?: number;
  is_zakatable?: boolean;
  is_mine?: boolean;
  use_live_gold_price?: boolean;
};

interface SeedAccount {
  name: string;
  platform?: string;
  allocations: SeedAllocation[];
  /**
   * Past totals for the account's value-over-time trend: [days ago, share of
   * today's total]. Ends at 1 so the line lands on the current figure.
   */
  history: [number, number][];
}

// Kept small on purpose so a capture test is easy to follow: three accounts of
// RM1,000 each, matching the fake alerts in dev-capture-samples.ts. No
// transactions: those come from running the fake alerts.
const ACCOUNTS: SeedAccount[] = [
  {
    // Steady saving: climbs over the months.
    name: "Maybank Savings",
    platform: "Maybank",
    allocations: [{ category: "CASH", amount: 1000 }],
    history: [[200, 0.55], [150, 0.62], [110, 0.7], [75, 0.78], [45, 0.88], [20, 0.95], [6, 1]],
  },
  {
    // RM1,000 across two lines. The first is the default (payment) line; the
    // second is for testing a transfer into a specific line.
    name: "Touch 'n Go eWallet",
    platform: "Touch 'n Go",
    allocations: [
      { label: "Default", category: "CASH", amount: 900 },
      { label: "Parents' money", category: "CASH", amount: 100 },
    ],
    // Topped up and spent: bounces around.
    history: [[170, 1.3], [120, 0.9], [80, 1.15], [50, 0.7], [30, 1.2], [12, 0.85], [2, 1]],
  },
  {
    name: "CIMB Current",
    platform: "CIMB",
    allocations: [{ category: "CASH", amount: 1000 }],
    // Peaked, then dipped before recovering.
    history: [[190, 0.9], [140, 1.1], [100, 1.4], [60, 1.0], [35, 0.6], [15, 0.8], [4, 1]],
  },
];

const LIABILITIES: Partial<LiabilityInterface>[] = [
  { name: "Car Loan (Perodua Myvi)", category: "debt", total_balance: 38500, monthly_payment: 780 },
  { name: "Credit Card", category: "debt", total_balance: 1500, monthly_payment: 300 },
  { name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 1200 },
];

/** Replaces the account's value history with the backdated series, so its trend has something to show. */
async function seedHistory(assetId: number, a: SeedAccount): Promise<void> {
  const db = await getDb();
  const total = a.allocations.reduce((sum, al) => sum + (al.is_mine === false ? 0 : (al.amount ?? 0)), 0);
  await db.runAsync("DELETE FROM asset_value_history WHERE asset_id = ?", assetId);
  for (const [daysAgo, share] of a.history) {
    const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
    await db.runAsync(
      "INSERT INTO asset_value_history (asset_id, quantity, price, recorded_at) VALUES (?, NULL, ?, ?)",
      assetId,
      Math.round(total * share * 100) / 100,
      at,
    );
  }
}

export async function seedAssets(): Promise<number> {
  for (const a of ACCOUNTS) {
    const account = await createAsset({ name: a.name, platform: a.platform, note: SEED_NOTE });
    for (const al of a.allocations) await addAllocation({ asset_id: account.id, ...al });
    await seedHistory(account.id, a);
  }
  return ACCOUNTS.length;
}

export async function seedLiabilities(): Promise<number> {
  for (const l of LIABILITIES) await createLiability(l);
  return LIABILITIES.length;
}

export async function seedAll(): Promise<{ assets: number; liabilities: number }> {
  const assets = await seedAssets();
  const liabilities = await seedLiabilities();
  return { assets, liabilities };
}

/**
 * Everything the user entered or the app recorded for them, children before
 * parents. Settings, caches and synced reference data (nisab rates, LHDN relief
 * caps, backup history) are kept, so the app behaves the same after a wipe.
 */
const USER_DATA_TABLES = [
  "goal_sources",
  "goals",
  "receipt_attachments",
  "transactions",
  "recurring_transactions",
  "pending_transactions",
  "capture_account_rules",
  "asset_value_history",
  "asset_items",
  "asset_allocations",
  "assets",
  "liability_payments",
  "payment_reminders",
  "liabilities",
  "zakat_tracker",
  "vault_documents",
];

/** Dev only: deletes all user data from this device's database. Returns how many rows were deleted. */
export async function wipeAllData(): Promise<number> {
  const db = await getDb();
  let total = 0;
  await db.execAsync("BEGIN");
  try {
    for (const table of USER_DATA_TABLES) {
      const res = await db.runAsync(`DELETE FROM ${table}`);
      total += res.changes;
    }
    await db.execAsync("COMMIT");
  } catch (err) {
    await db.execAsync("ROLLBACK");
    throw err;
  }
  // Start ids from 1 again, so a fresh seed looks like a fresh install.
  const list = USER_DATA_TABLES.map((t) => `'${t}'`).join(", ");
  await db.runAsync(`DELETE FROM sqlite_sequence WHERE name IN (${list})`).catch(() => {});
  return total;
}
