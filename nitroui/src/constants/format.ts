/**
 * Shared byte-size and friendly-date formatting for screens.
 *
 * formatSize follows the shapes already used inline across mobile/nitro
 * (Vault, backup lists, receipt rows — "0 B", "512 B", "1.5 KB", "2 MB") with
 * KB/MB/GB all at one decimal, trailing ".0" trimmed ("1 KB", not "1.0 KB").
 *
 * formatFriendlyDate renders "13 Dec 2026" (day numeric, short month, year),
 * matching mobile's en-MY/en-GB `day/month/year` shapes. A leading
 * YYYY-MM-DD is formatted from its stored parts (no timezone shift, cf.
 * VaultScreen's formatDatePart); anything unrecognised falls back to the
 * first 10 characters of the input.
 */

const UNITS = ["KB", "MB", "GB"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const unitIndex = bytes < 1024 * 1024 ? 0 : bytes < 1024 * 1024 * 1024 ? 1 : 2;
  const value = bytes / 1024 ** (unitIndex + 1);
  return `${value.toFixed(1).replace(/\.0$/, "")} ${UNITS[unitIndex]}`;
}

export function formatFriendlyDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  if (match && month) return `${Number(match[3])} ${month} ${match[1]}`;
  return iso.slice(0, 10);
}
