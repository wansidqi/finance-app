/**
 * Local-only monthly checklist for all liabilities (both debts and
 * commitments). By default a liability counts as paid for a month when there
 * is an expense transaction in that month with `liability_id` set to it (Pay
 * now, or a manually matched payment — `payLiability` sets `liability_id` for
 * both debts and commitments). The user can override either direction for a
 * given month — tick "paid" without a transaction, or untick "paid" despite
 * one — and those overrides live in SQLite so they survive restarts.
 */
import { periodContaining, inPeriod, type Period } from "@/components/transactions/period";
import { effectiveMonthlyPayment, type LiabilityInterface } from "@/interface/liability";
import type { TransactionInterface } from "@/interface/transaction";
import { getDb } from "./db";

/** liability id -> manual paid/unpaid override for one month. */
export type ChecklistOverrides = Record<number, boolean>;

export type ChecklistRow = {
  liability: LiabilityInterface;
  amount: number;
  /** What linked transactions say, before any override. */
  autoPaid: boolean;
  /** Effective status shown in the checklist. */
  paid: boolean;
  /** Whether a manual override is active for this month. */
  manual: boolean;
  statusLabel: string;
};

/** "YYYY-MM" for the local calendar month containing `period.start`. */
export function monthKeyOf(period: Period): string {
  const y = period.start.getFullYear();
  const m = period.start.getMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

function monthStartMs(month: string): number | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) return null;
  return new Date(y, m - 1, 1).getTime();
}

export async function getChecklistOverrides(month: string): Promise<ChecklistOverrides> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ liability_id: number; paid: number }>(
    "SELECT liability_id, paid FROM commitment_checklist_overrides WHERE month = ?",
    month,
  );
  const overrides: ChecklistOverrides = {};
  for (const row of rows) overrides[row.liability_id] = row.paid === 1;
  return overrides;
}

/** All months that have at least one override (for stepper bounds). */
export async function getChecklistOverrideMonths(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ month: string }>(
    "SELECT DISTINCT month FROM commitment_checklist_overrides",
  );
  return rows.map((r) => r.month).filter((m) => monthStartMs(m) != null);
}

export async function setChecklistOverride(month: string, liabilityId: number, paid: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO commitment_checklist_overrides (month, liability_id, paid)
     VALUES (?, ?, ?)
     ON CONFLICT(month, liability_id) DO UPDATE SET paid = excluded.paid`,
    month,
    liabilityId,
    paid ? 1 : 0,
  );
}

export async function clearChecklistOverrides(month: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM commitment_checklist_overrides WHERE month = ?", month);
}

/**
 * Resolves each liability's effective paid status for `period` (debts and
 * commitments alike): linked expense transactions first, then any manual
 * override for that (month, liability).
 */
export function resolveChecklist(
  liabilities: LiabilityInterface[],
  transactions: TransactionInterface[],
  period: Period,
  overrides: ChecklistOverrides,
): ChecklistRow[] {
  const paidIds = new Set<number>();
  for (const t of transactions) {
    if (t.type === "expense" && t.liability_id != null && inPeriod(period, t.occurred_at)) {
      paidIds.add(t.liability_id);
    }
  }

  return liabilities.map((liability) => {
    const autoPaid = paidIds.has(liability.id);
    const override = overrides[liability.id];
    const manual = override !== undefined;
    const paid = manual ? Boolean(override) : autoPaid;
    const status = manual ? (paid ? "Paid manually" : "Marked unpaid") : paid ? "Paid" : "Unpaid";
    const kindLabel = String(liability.category ?? "").toLowerCase() === "commitment" ? "Commitment" : "Debt";
    return {
      liability,
      amount: effectiveMonthlyPayment(liability),
      autoPaid,
      paid,
      manual,
      statusLabel: `${kindLabel} • ${status}`,
    };
  });
}

/**
 * Month stepper bounds: back up to 12 months (and further whenever older
 * linked payments or overrides exist), forward up to the current month (and
 * beyond only if a linked payment or override exists in a later month).
 */
export function checklistStepBounds(
  period: Period,
  transactions: TransactionInterface[],
  overrideMonths: string[],
  now: Date = new Date(),
): { canBack: boolean; canForward: boolean } {
  const current = periodContaining("month", now);
  let minMs = new Date(current.start.getFullYear(), current.start.getMonth() - 12, 1).getTime();
  let maxMs = current.end.getTime();

  for (const t of transactions) {
    if (t.liability_id == null) continue;
    const ms = new Date(t.occurred_at).getTime();
    if (Number.isNaN(ms)) continue;
    if (ms < minMs) minMs = ms;
    if (ms > maxMs) maxMs = ms;
  }
  for (const month of overrideMonths) {
    const ms = monthStartMs(month);
    if (ms == null) continue;
    if (ms < minMs) minMs = ms;
    if (ms > maxMs) maxMs = ms;
  }

  return {
    canBack: period.start.getTime() > minMs,
    canForward: period.end.getTime() < maxMs,
  };
}
