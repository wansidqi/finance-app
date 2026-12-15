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
 */
export function effectiveMonthlyPayment(l: Pick<LiabilityInterface, "monthly_payment" | "total_balance">): number {
  const monthly = l.monthly_payment ?? 0;
  if (monthly > 0) return monthly;
  const balance = l.total_balance ?? 0;
  return balance > 0 ? balance : 0;
}
