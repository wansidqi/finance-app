// TEMPORARY dev-only seed data for assets, transactions and liabilities, and a wipe. Remove this file and
// components/dev/seed-button.tsx + wipe-button.tsx (plus their usage in components/asset/index.tsx) when no longer needed.
import { AssetCategory } from "@/interface/asset";
import { LiabilityInterface } from "@/interface/liability";
import { addAllocation, createAsset } from "./asset-service";
import { getDb } from "./db";
import { createLiability } from "./liability-service";
import { createTransaction, CreateTransactionInput } from "./transaction-service";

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

// Kept small on purpose so a capture test is easy to follow: three accounts at
// RM1,000 each, matching the fake alerts in dev-capture-samples.ts.
const ACCOUNTS: SeedAccount[] = [
  { name: "Maybank Savings", platform: "Maybank", allocations: [{ category: "CASH", amount: 1000 }] },
  {
    // The first line becomes the default (payment) line; the second is for a transfer into a specific line.
    name: "Touch 'n Go eWallet",
    platform: "Touch 'n Go",
    allocations: [
      { label: "Default", category: "CASH", amount: 1000 },
      { label: "Parents' money", category: "CASH", amount: 1000 },
    ],
  },
  { name: "CIMB Current", platform: "CIMB", allocations: [{ category: "CASH", amount: 1000 }] },
];

/** A line of a seed account: by label, else the account's first line. */
type LineRef = { account: string; line?: string };

type SeedTransaction = Omit<CreateTransactionInput, "allocation_id" | "to_allocation_id" | "occurred_at"> & {
  daysAgo: number;
  from: LineRef;
  to?: LineRef;
};

// Recorded through createTransaction, so the balances move just as they would in the app.
const TRANSACTIONS: SeedTransaction[] = [
  { type: "income", category: "salary", amount: 3000, description: "Salary", daysAgo: 6, from: { account: "Maybank Savings" } },
  { type: "expense", category: "bills", amount: 500, description: "House rent", daysAgo: 5, from: { account: "CIMB Current" } },
  {
    type: "transfer",
    amount: 100,
    description: "For parents",
    daysAgo: 3,
    from: { account: "Maybank Savings" },
    to: { account: "Touch 'n Go eWallet", line: "Parents' money" },
  },
  { type: "expense", category: "food", amount: 25, description: "Lunch at mamak", daysAgo: 1, from: { account: "Maybank Savings" } },
];

const LIABILITIES: Partial<LiabilityInterface>[] = [
  { name: "Car Loan (Perodua Myvi)", category: "debt", total_balance: 38500, monthly_payment: 780 },
  { name: "Credit Card", category: "debt", total_balance: 1500, monthly_payment: 300 },
  { name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 1200 },
];

/** Adds the accounts; returns each account's line ids by label ("" for an unlabelled line). */
export async function seedAssets(): Promise<Map<string, Map<string, number>>> {
  const lines = new Map<string, Map<string, number>>();
  for (const a of ACCOUNTS) {
    const account = await createAsset({ name: a.name, platform: a.platform, note: SEED_NOTE });
    const byLabel = new Map<string, number>();
    for (const al of a.allocations) {
      const created = await addAllocation({ asset_id: account.id, ...al });
      byLabel.set(al.label ?? "", created.id);
    }
    lines.set(a.name, byLabel);
  }
  return lines;
}

export async function seedTransactions(lines: Map<string, Map<string, number>>): Promise<number> {
  const lineId = (ref: LineRef): number => {
    const byLabel = lines.get(ref.account);
    const id = ref.line != null ? byLabel?.get(ref.line) : byLabel?.values().next().value;
    if (id == null) throw new Error(`Seed: no line "${ref.line ?? "(first)"}" in ${ref.account}`);
    return id;
  };
  for (const { daysAgo, from, to, ...t } of TRANSACTIONS) {
    const when = new Date();
    when.setDate(when.getDate() - daysAgo);
    await createTransaction({
      ...t,
      occurred_at: when.toISOString(),
      note: SEED_NOTE,
      allocation_id: lineId(from),
      to_allocation_id: to ? lineId(to) : null,
    });
  }
  return TRANSACTIONS.length;
}

export async function seedLiabilities(): Promise<number> {
  for (const l of LIABILITIES) await createLiability(l);
  return LIABILITIES.length;
}

export async function seedAll(): Promise<{ assets: number; transactions: number; liabilities: number }> {
  const lines = await seedAssets();
  const transactions = await seedTransactions(lines);
  const liabilities = await seedLiabilities();
  return { assets: lines.size, transactions, liabilities };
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
