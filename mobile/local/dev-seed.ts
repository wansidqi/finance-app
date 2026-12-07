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
}

// Kept small on purpose so a capture test is easy to follow: five accounts,
// with Maybank / CIMB / Touch 'n Go matching the fake alerts in dev-capture-samples.ts.
const ACCOUNTS: SeedAccount[] = [
  { name: "Maybank Savings", platform: "Maybank", allocations: [{ category: "CASH", amount: 5000 }] },
  { name: "CIMB Current", platform: "CIMB", allocations: [{ category: "CASH", amount: 2000 }] },
  {
    // Default line + a second line, for testing a transfer into a specific line.
    name: "Touch 'n Go eWallet",
    platform: "Touch 'n Go",
    allocations: [
      { label: "My balance", category: "CASH", amount: 200 },
      { label: "GO+ Savings", category: "CASH", amount: 1000 },
    ],
  },
  { name: "Tabung Haji", platform: "Tabung Haji", allocations: [{ category: "CASH", amount: 3000 }] },
  {
    name: "Public Gold",
    platform: "Public Gold",
    allocations: [
      { label: "Gold bar 10g", category: "GOLD", amount: 3050, quantity: 10, unit: "gram", cost_basis: 2800 },
    ],
  },
];

const LIABILITIES: Partial<LiabilityInterface>[] = [
  { name: "Car Loan (Perodua Myvi)", category: "debt", total_balance: 38500, monthly_payment: 780 },
  { name: "Credit Card", category: "debt", total_balance: 1500, monthly_payment: 300 },
  { name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 1200 },
];

export async function seedAssets(): Promise<number> {
  for (const a of ACCOUNTS) {
    const account = await createAsset({ name: a.name, platform: a.platform, note: SEED_NOTE });
    for (const al of a.allocations) await addAllocation({ asset_id: account.id, ...al });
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
