import type { TransactionCategory } from "@/interface/transaction";
import { createTransaction, deleteTransaction, getAllTransactions } from "./transaction-service";

// TEMPORARY dev-only perf seed: ~1,500 synthetic past transactions so list
// scrolling can be stress-tested on a long Activity list. Rows are unlinked
// (no account), so balances never move; every row carries note "[seed-perf]"
// so they can be deleted back out cleanly. Remove with components/dev/ when
// no longer needed.

export const SEED_PERF_NOTE = "[seed-perf]";
export const SEED_PERF_COUNT = 1500;

const EXPENSE_CATEGORIES: TransactionCategory[] = [
  "food",
  "groceries",
  "transport",
  "bills",
  "shopping",
  "health",
  "education",
  "family",
  "entertainment",
  "travel",
  "other",
];

const MERCHANTS = [
  "GrabFood",
  "99 Speedmart",
  "Petronas",
  "Shopee",
  "Lazada",
  "TGV Cinemas",
  "Watsons",
  "Guardian",
  "Jaya Grocer",
  "Village Grocer",
  "McDonald's",
  "KFC",
  "Starbucks",
  "ZUS Coffee",
  "Parking",
  "Toll",
  "Klinik Mediviron",
  "Farmasi Tan",
  "BookXcess",
  "MR DIY",
  "Decathlon",
  "IKEA",
  "Uncle Bob",
  "Nasi Kandar Pelita",
];

const EMPLOYERS = ["Acme Sdn Bhd", "GlobalTech MY", "Nusantara Labs", "Sentral Retail"];

/** Deterministic PRNG (mulberry32) so a reseed produces the same set. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Adds `count` synthetic transactions spread over the past ~2 years.
 * Unlinked, so no account balance moves; sequential creates through the
 * normal service path (server when online, outbox queue when offline).
 */
export async function seedPerfTransactions(
  count = SEED_PERF_COUNT,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const rand = mulberry32(20261215);
  const dayMs = 86_400_000;
  for (let i = 0; i < count; i++) {
    const occurred = new Date(Date.now() - Math.floor(rand() * 730) * dayMs);
    occurred.setHours(8 + Math.floor(rand() * 13), Math.floor(rand() * 60), 0, 0);
    const income = rand() >= 0.85;
    if (income) {
      const salary = rand() < 0.4;
      const amount = salary ? round2(2500 + rand() * 5500) : round2(10 + rand() * 490);
      await createTransaction({
        type: "income",
        amount,
        occurred_at: occurred.toISOString(),
        description: salary
          ? `Salary · ${EMPLOYERS[Math.floor(rand() * EMPLOYERS.length)]}`
          : `Seed · ${MERCHANTS[Math.floor(rand() * MERCHANTS.length)]}`,
        note: SEED_PERF_NOTE,
        category: salary ? "salary" : (["gift", "refund", "dividend", "other"] as TransactionCategory[])[Math.floor(rand() * 4)],
        allocation_id: null,
      });
    } else {
      await createTransaction({
        type: "expense",
        amount: round2(1 + rand() * rand() * 499),
        occurred_at: occurred.toISOString(),
        description: `Seed · ${MERCHANTS[Math.floor(rand() * MERCHANTS.length)]}`,
        note: SEED_PERF_NOTE,
        category: EXPENSE_CATEGORIES[Math.floor(rand() * EXPENSE_CATEGORIES.length)],
        allocation_id: null,
      });
    }
    onProgress?.(i + 1, count);
  }
  return count;
}

/** How many seeded transactions currently exist (local note marker). */
export async function countSeededTransactions(): Promise<number> {
  const all = await getAllTransactions();
  return all.filter((t) => t.note === SEED_PERF_NOTE).length;
}

/** Deletes every seeded transaction (and only those). Returns how many. */
export async function deleteSeededTransactions(
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const seeded = (await getAllTransactions()).filter((t) => t.note === SEED_PERF_NOTE);
  for (let i = 0; i < seeded.length; i++) {
    await deleteTransaction(seeded[i].id);
    onProgress?.(i + 1, seeded.length);
  }
  return seeded.length;
}
