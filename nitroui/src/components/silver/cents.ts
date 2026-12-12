/**
 * Cents-first money entry, the way banking and e-wallet apps do it: digits fill
 * from the right, so typing 1, 0, 0 reads 0.01 → 0.10 → 1.00. The user never
 * types a decimal point.
 *
 * Values stay plain decimal strings ("1500.00", "-12.34", or "" for empty) so
 * every caller's existing Number()/parseFloat() keeps working.
 *
 * Ported verbatim from mobile/components/silver/cents.ts (pure logic, no RN deps).
 */

/** 13 digits of cents ≈ RM 99 billion, well inside Number's safe-integer range. */
const MAX_DIGITS = 13;

/** Turns a stored value (e.g. "1500", "12.5", "1,234.56") into the canonical "1500.00" form, or "" when empty/invalid. */
export function normalizeMoney(value: string | null | undefined): string {
  if (value == null) return "";
  const cleaned = String(value).replace(/[,\s]/g, "");
  if (cleaned === "" || cleaned === "-") return "";
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return "";
  return n.toFixed(2);
}

/**
 * Applies a raw edit from the text field. Every digit in the edited text is read
 * as cents, so appending a digit shifts the amount left and backspace shifts it
 * right. With allowNegative, each "-" typed toggles the sign.
 */
export function applyCentsEdit(text: string, allowNegative = false): string {
  const minusCount = allowNegative ? (text.match(/-/g)?.length ?? 0) : 0;
  const negative = minusCount % 2 === 1;
  const digits = text.replace(/\D/g, "").replace(/^0+/, "").slice(0, MAX_DIGITS);
  // A lone "-" is kept so a withdrawal can be started with the sign.
  if (digits === "") return negative ? "-" : "";
  const cents = Number(digits);
  const abs = (cents / 100).toFixed(2);
  return negative ? `-${abs}` : abs;
}

/** Thousands-grouped display text for a canonical value: "1500.00" → "1,500.00". */
export function displayMoney(value: string | null | undefined): string {
  if (value === "-") return "-";
  const canonical = normalizeMoney(value);
  if (canonical === "") return "";
  const negative = canonical.startsWith("-");
  const [whole, frac] = canonical.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${grouped}.${frac}`;
}
