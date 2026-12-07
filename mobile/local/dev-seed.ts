// TEMPORARY dev-only seed data for assets and liabilities. Remove this file and
// components/dev/seed-button.tsx (plus its usage in components/asset/index.tsx) when no longer needed.
import { AssetCategory } from "@/interface/asset";
import { LiabilityInterface } from "@/interface/liability";
import { addAllocation, createAsset } from "./asset-service";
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

const ACCOUNTS: SeedAccount[] = [
  { name: "Maybank Savings", platform: "Maybank", allocations: [{ category: "CASH", amount: 12500 }] },
  { name: "CIMB Current", platform: "CIMB", allocations: [{ category: "CASH", amount: 4800.5 }] },
  { name: "Tabung Haji", platform: "Tabung Haji",allocations: [{ category: "CASH", amount: 9300 }] },
  {
    name: "Touch 'n Go eWallet",
    platform: "Touch 'n Go",
    allocations: [
      { label: "My balance", category: "CASH", amount: 350 },
      { label: "Held for friend", category: "CASH", amount: 120, is_mine: false },
    ],
  },
  {
    name: "Public Gold",
    platform: "Public Gold",
    allocations: [
      { label: "Gold bar 10g", category: "GOLD", amount: 3050, quantity: 10, unit: "gram", cost_basis: 2800 },
      { label: "Live gold 5g", category: "GOLD", quantity: 5, unit: "gram", use_live_gold_price: true },
    ],
  },
  {
    name: "Poh Kong Jewellery",
    platform: "Poh Kong",
    allocations: [
      { label: "Worn jewellery", category: "GOLD", amount: 7600, quantity: 25, unit: "gram", is_zakatable: false },
    ],
  },
  {
    // One account, two categories.
    name: "Moomoo",
    platform: "Moomoo",
    allocations: [
      { label: "Apple (AAPL)", category: "STOCK", amount: 880, quantity: 10, unit: "unit", cost_basis: 760 },
      { label: "Cash balance", category: "CASH", amount: 1500 },
    ],
  },
  {
    name: "Bursa Malaysia",
    platform: "Bursa Malaysia",
    allocations: [
      { label: "Maybank (1155)", category: "STOCK", amount: 4900, quantity: 500, unit: "unit", cost_basis: 4450 },
      { label: "Public Bank (1295)", category: "STOCK", amount: 4200, quantity: 1000, unit: "unit", cost_basis: 4050 },
    ],
  },
  {
    name: "Luno",
    platform: "Luno",
    allocations: [
      { label: "Bitcoin (BTC)", category: "CRYPTO", amount: 8400, quantity: 0.02, unit: "BTC", cost_basis: 7000 },
      { label: "Ethereum (ETH)", category: "CRYPTO", amount: 6250, quantity: 0.5, unit: "ETH", cost_basis: 5500 },
    ],
  },
];

const LIABILITIES: Partial<LiabilityInterface>[] = [
  { name: "Car Loan (Perodua Myvi)", category: "debt", total_balance: 38500, monthly_payment: 780 },
  { name: "Home Loan", category: "debt", total_balance: 285000, monthly_payment: 1650 },
  { name: "PTPTN Education Loan", category: "debt", total_balance: 14200, monthly_payment: 250 },
  { name: "Credit Card", category: "debt", total_balance: 3200, monthly_payment: 400 },
  { name: "Personal Loan", category: "debt", total_balance: 9000, monthly_payment: 520 },
  { name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 1200 },
  { name: "Insurance Premium", category: "commitment", total_balance: 0, monthly_payment: 310 },
  { name: "Internet & Phone", category: "commitment", total_balance: 0, monthly_payment: 139 },
  { name: "Parents Allowance", category: "commitment", total_balance: 0, monthly_payment: 500 },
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
