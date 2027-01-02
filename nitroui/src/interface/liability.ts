export interface LiabilityInterface {
  id: number;
  user_id?: number;
  name: string;
  category: "debt" | "commitment";
  total_balance: number | null;
  monthly_payment: number;
  status?: "ACTIVE" | "INACTIVE";
  remaining_month?: number | null;
  // Optional payment reminder, backed by a linked `payment_reminders` row.
  // `reminder_due_date` is `undefined` when writing to mean "leave as-is",
  // an ISO string to enable/reschedule, or `null` to disable the reminder.
  reminder_id?: number | null;
  /** The account its payments come out of (Pay now); asked the first time it is paid. */
  pay_from_asset_id?: number | null;
  reminder_due_date?: string | null;
  reminder_status?: "ACTIVE" | "PAUSED" | "COMPLETED" | null;
  created_at?: string | Date;
  updated_at?: string | Date;
}

/**
 * The monthly payment to default to: the stored monthly payment when one is
 * set, otherwise the total balance (a liability with no monthly payment is
 * treated as payable in full). Falls back to 0 when both are unset.
 *
 * Cap rule for debts: the result can never exceed the balance left, so a
 * nearly-paid-off debt (e.g. RM100 left with a stale RM300 monthly) is
 * presented as RM100, never an overpayment. Commitments (rent, bills;
 * category "commitment", no balance) keep the historical fallback and are
 * never clamped by their 0/null total_balance.
 */
export function effectiveMonthlyPayment(
  l: Pick<LiabilityInterface, "monthly_payment" | "total_balance"> & { category?: string | null },
): number {
  const monthly = l.monthly_payment ?? 0;
  const balance = l.total_balance;
  const isCommitment = String(l.category ?? "").toLowerCase() === "commitment";
  // Commitments (rent, bills) have no balance: keep the historical fallback.
  if (isCommitment || balance == null) {
    if (monthly > 0) return monthly;
    const b = balance ?? 0;
    return b > 0 ? b : 0;
  }
  // Debts: never present a monthly amount larger than the debt left.
  const b = Math.max(0, balance);
  if (b <= 0) return 0;
  const base = monthly > 0 ? monthly : b; // 0 = unset -> follow balance
  return Math.min(base, b);
}
