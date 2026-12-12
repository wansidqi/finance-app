/**
 * Money is stored as a floating-point number (SQLite REAL on the phone, MySQL DOUBLE on the
 * server). Every write and every aggregate (sum, total, share of a total) is rounded to 2
 * decimals with this, so adding up many amounts never shows 1234.5600000001. The server has
 * the same helper (`round2` in scriptc-backend/src/shared/validate.ts); keep them identical.
 */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
