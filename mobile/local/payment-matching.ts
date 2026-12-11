import type { TransactionInterface, TransactionType } from "@/interface/transaction";
import { getLinkableAccounts } from "./capture-account-service";
import { getDb } from "./db";
import { shouldUseLocalWrites } from "./data-source";
import * as remote from "./remote/payment-matching";
import { getTransactionById } from "./transaction-service";

/**
 * One payment can reach the ledger twice: from its bank's alert, and by hand
 * (Pay now on a commitment, or recording a due repeat). Each side looks for
 * the other within this many days, so the payment is kept once.
 */
export const MATCH_WINDOW_DAYS = 3;

type Candidate = Pick<
  TransactionInterface,
  "id" | "type" | "allocation_id" | "to_allocation_id" | "capture_source" | "liability_id" | "recurring_id"
>;

async function assetsByLine(): Promise<Map<number, number>> {
  return new Map((await getLinkableAccounts()).map((l) => [l.allocation_id, l.asset_id]));
}

async function nearby(amount: number, around: string, where: string): Promise<Candidate[]> {
  const db = await getDb();
  return db.getAllAsync<Candidate>(
    `SELECT id, type, allocation_id, to_allocation_id, capture_source, liability_id, recurring_id
     FROM transactions
     WHERE ABS(amount - ?) < 0.005 AND ABS(julianday(occurred_at) - julianday(?)) <= ? AND (${where})
     ORDER BY ABS(julianday(occurred_at) - julianday(?)), id`,
    amount,
    around,
    MATCH_WINDOW_DAYS,
    around,
  );
}

/**
 * A payment captured from an alert that is this one being recorded by hand:
 * same amount, within a few days, money moving the same way through the same
 * account (or an alert that found no account). For a transfer, either of its
 * two alerts counts: the out side from the From account, the in side to the
 * To account. Ones already tied to a commitment or repeat are left alone.
 */
export async function findCapturedTwin(planned: {
  type: TransactionType;
  amount: number;
  /** The account money leaves (expense, transfer) or arrives in (income). */
  asset: number | null;
  /** A transfer's To account. */
  toAsset?: number | null;
  around: string;
}): Promise<TransactionInterface | null> {
  if (await shouldUseLocalWrites()) return findCapturedTwinLocal(planned);
  return remote.findCapturedTwin(planned);
}

export async function findCapturedTwinLocal(planned: {
  type: TransactionType;
  amount: number;
  /** The account money leaves (expense, transfer) or arrives in (income). */
  asset: number | null;
  /** A transfer's To account. */
  toAsset?: number | null;
  around: string;
}): Promise<TransactionInterface | null> {
  const lines = await assetsByLine();
  const assetOf = (line: number | null) => (line != null ? (lines.get(line) ?? null) : null);
  const same = (line: number | null, asset: number | null) => line == null || asset == null || assetOf(line) === asset;

  const found = (
    await nearby(planned.amount, planned.around, "capture_source IS NOT NULL AND liability_id IS NULL AND recurring_id IS NULL")
  ).find((t) => {
    if (planned.type !== "transfer") return t.type === planned.type && same(t.allocation_id, planned.asset);
    if (t.type === "transfer")
      return assetOf(t.allocation_id) === planned.asset && assetOf(t.to_allocation_id) === (planned.toAsset ?? null);
    if (t.type === "expense") return t.allocation_id != null && assetOf(t.allocation_id) === planned.asset;
    return t.allocation_id != null && assetOf(t.allocation_id) === (planned.toAsset ?? null);
  });
  return found ? getTransactionById(found.id) : null;
}

/**
 * The other way round: a payment already recorded by hand (Pay now, a
 * recorded repeat) that this captured alert is about. Each hand-recorded
 * income or expense takes one alert; a transfer takes its out and in alerts.
 */
export async function findPlannedTwin(
  type: "income" | "expense",
  amount: number,
  line: number | null,
  occurredAt: string,
): Promise<TransactionInterface | null> {
  if (!(await shouldUseLocalWrites())) return remote.findPlannedTwin(type, amount, line, occurredAt);
  const lines = await assetsByLine();
  const assetOf = (l: number | null) => (l != null ? (lines.get(l) ?? null) : null);
  const asset = assetOf(line);

  const found = (
    await nearby(
      amount,
      occurredAt,
      "(liability_id IS NOT NULL OR recurring_id IS NOT NULL) AND (type = 'transfer' OR capture_source IS NULL)",
    )
  ).find((t) => {
    if (t.type === "transfer") {
      if (asset == null) return false;
      return type === "expense" ? assetOf(t.allocation_id) === asset : assetOf(t.to_allocation_id) === asset;
    }
    if (t.type !== type) return false;
    return t.allocation_id == null || asset == null || assetOf(t.allocation_id) === asset;
  });
  return found ? getTransactionById(found.id) : null;
}

/** Ties a transaction to the commitment or repeat it pays. */
export async function linkTransaction(id: number, link: { liability_id?: number; recurring_id?: number }) {
  if (await shouldUseLocalWrites()) return linkTransactionLocal(id, link);
  return remote.linkTransaction(id, link);
}

export async function linkTransactionLocal(id: number, link: { liability_id?: number; recurring_id?: number }) {
  const db = await getDb();
  if (link.liability_id != null) await db.runAsync("UPDATE transactions SET liability_id = ? WHERE id = ?", link.liability_id, id);
  if (link.recurring_id != null) await db.runAsync("UPDATE transactions SET recurring_id = ? WHERE id = ?", link.recurring_id, id);
}

/** Notes that an alert confirmed this hand-recorded payment, so it shows as captured and takes no second alert. */
export async function markConfirmedByAlert(id: number, source: string, app: string | null, hint: string | null) {
  if (!(await shouldUseLocalWrites())) return remote.markConfirmedByAlert(id, source, app, hint);
  const db = await getDb();
  await db.runAsync(
    `UPDATE transactions SET capture_source = COALESCE(capture_source, ?), capture_app = COALESCE(capture_app, ?),
            capture_hint = COALESCE(capture_hint, ?) WHERE id = ?`,
    source,
    app,
    hint,
    id,
  );
}
