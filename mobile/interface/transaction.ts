/**
 * Money in, money out, or money moving between the user's own account lines.
 * What kind of income or expense (salary, dividend, loan, zakat...) is its
 * category. Older types (dividend, debt_payment...) became categories in
 * schema migration 26.
 */
export type TransactionType = "income" | "expense" | "transfer";

/** Types that bring money in. A transfer is neither in nor out overall: its From line goes down, its To line up. */
export const INFLOW_TRANSACTION_TYPES: TransactionType[] = ["income"];

/** What a transaction does to its (From) linked line's balance: + for money in, - for money out. */
export function balanceDelta(type: TransactionType, amount: number): number {
  return INFLOW_TRANSACTION_TYPES.includes(type) ? amount : -amount;
}

/**
 * Why an automatically recorded transaction wants a look:
 * - needs_account: no confident account match, so no balance was changed.
 * - possible_transfer: an opposite payment of the same amount came in around
 *   the same time, so this may be money moving between the user's own accounts.
 * - possible_duplicate: another app alerted the same payment.
 */
export type TransactionAttention = "needs_account" | "possible_transfer" | "possible_duplicate";

/**
 * What an `expense` was for (Reports). "debt" and "zakat" show as
 * Commitments and Zakat in Reports; "investment" is money put into
 * investments, counted as invested rather than spent.
 */
export type SpendingCategory =
  | "food"
  | "groceries"
  | "transport"
  | "bills"
  | "shopping"
  | "health"
  | "education"
  | "family"
  | "entertainment"
  | "travel"
  | "giving"
  | "debt"
  | "zakat"
  | "investment"
  | "other";

/** Where `income` came from (Reports). "investment" is selling an investment: money back, not earnings. */
export type IncomeCategory = "salary" | "business" | "dividend" | "interest" | "gift" | "refund" | "investment" | "other";

/** Expenses use a SpendingCategory, income an IncomeCategory; transfers have none. */
export type TransactionCategory = SpendingCategory | IncomeCategory;

export interface TransactionInterface {
  id: number;
  type: TransactionType;
  amount: number;
  occurred_at: string;
  description: string | null;
  note: string | null;
  // LHDN tax relief tagging (Phase 4) — only meaningful when set together;
  // most transactions leave both null.
  tax_relief_category: string | null;
  assessment_year: number | null;
  /** SpendingCategory for an expense, IncomeCategory for income, null for a transfer or uncategorised ("Others"). */
  category: TransactionCategory | null;
  /** The account allocation whose balance this moved (a transfer's From line); null when not linked. */
  allocation_id: number | null;
  /** Exactly what was added to (+) or taken from (-) that allocation, so an edit or delete can undo it. */
  applied_delta: number | null;
  /** A transfer's To line; null for income and expenses. */
  to_allocation_id: number | null;
  /** Exactly what was added to the To line. */
  to_applied_delta: number | null;
  /** Set when recorded automatically from a payment alert: "android_notification" or "ios_shortcut". */
  capture_source: string | null;
  /** The alerting app (Android package or "apple_pay") and the card/account it named, used to learn its account. */
  capture_app: string | null;
  capture_hint: string | null;
  attention: TransactionAttention | null;
  created_at?: string;
  updated_at?: string;
}
