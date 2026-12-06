// TEMPORARY dev-only seed data for assets and liabilities. Remove this file and
// components/dev/seed-button.tsx (plus its two usages) when no longer needed.
import { AssetInterface } from "@/interface/asset";
import { LiabilityInterface } from "@/interface/liability";
import { createAsset } from "./asset-service";
import { createLiability } from "./liability-service";

const SEED_NOTE = "[seed]";

const ASSETS: Partial<AssetInterface>[] = [
  // Cash
  { category: "CASH", platform: "Maybank", name: "Savings Account", quantity: 1, price: 12500, unit: "RM" },
  { category: "CASH", platform: "CIMB", name: "Current Account", quantity: 1, price: 4800.5, unit: "RM" },
  { category: "CASH", platform: "Tabung Haji", name: "Hajj Savings", quantity: 1, price: 9300, unit: "RM", goal: 25000 },
  { category: "CASH", platform: "Touch 'n Go", name: "eWallet", quantity: 1, price: 350, unit: "RM" },
  { category: "CASH", platform: "Bank Islam", name: "Emergency Fund", quantity: 1, price: 15000, unit: "RM", goal: 30000 },
  // Gold
  { category: "GOLD", platform: "Public Gold", name: "Gold Bar 10g", quantity: 10, price: 3050, unit: "gram", cost_basis: 2800 },
  { category: "GOLD", platform: "Kijang Emas", name: "Kijang Emas 1oz", quantity: 31.1, price: 9500, unit: "gram", cost_basis: 8900 },
  { category: "GOLD", platform: "Poh Kong", name: "Gold Jewellery", quantity: 25, price: 7600, unit: "gram", is_calculate: false },
  // Stocks
  { category: "STOCK", platform: "Bursa Malaysia", name: "Maybank (1155)", quantity: 500, price: 9.8, unit: "unit", cost_basis: 8.9 },
  { category: "STOCK", platform: "Bursa Malaysia", name: "Public Bank (1295)", quantity: 1000, price: 4.2, unit: "unit", cost_basis: 4.05 },
  { category: "STOCK", platform: "Moomoo", name: "Apple (AAPL)", quantity: 10, price: 880, unit: "unit", cost_basis: 760 },
  { category: "STOCK", platform: "Versa", name: "Syariah Equity Fund", quantity: 1, price: 6200, unit: "RM", cost_basis: 5500 },
  // Crypto
  { category: "CRYPTO", platform: "Luno", name: "Bitcoin (BTC)", quantity: 0.02, price: 420000, unit: "BTC", cost_basis: 350000 },
  { category: "CRYPTO", platform: "Luno", name: "Ethereum (ETH)", quantity: 0.5, price: 12500, unit: "ETH", cost_basis: 11000 },
  { category: "CRYPTO", platform: "Binance", name: "USDT", quantity: 300, price: 4.5, unit: "USDT" },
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
  for (const a of ASSETS) await createAsset({ note: SEED_NOTE, ...a });
  return ASSETS.length;
}

export async function seedLiabilities(): Promise<number> {
  for (const l of LIABILITIES) await createLiability(l);
  return LIABILITIES.length;
}
