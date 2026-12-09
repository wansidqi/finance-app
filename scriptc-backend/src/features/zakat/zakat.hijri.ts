// Ported from mobile/local/hijri.ts (estimate / addHijriYear / format). Pure, on epoch-ms numbers
// (scriptc has no Date setters). The live JAKIM lookup is not ported yet: dates are always the
// tabular estimate, which can be a day or two off Malaysia's sighting-based calendar.

const MONTH_NAMES = [
  "Muharram", "Safar", "Rabi' al-Awwal", "Rabi' al-Akhir", "Jumada al-Awwal", "Jumada al-Akhir",
  "Rajab", "Sha'ban", "Ramadan", "Shawwal", "Dhu al-Qi'dah", "Dhu al-Hijjah",
];

export interface HijriDate {
  year: number;
  month: number;
  day: number;
}

/** Julian day number of the UTC calendar date of `ms` (Fliegel & Van Flandern). */
export function toJulianDay(ms: number): number {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const a = Math.floor((14 - m) / 12);
  const y2 = y + 4800 - a;
  const m2 = m + 12 * a - 3;
  return day + Math.floor((153 * m2 + 2) / 5) + 365 * y2 + Math.floor(y2 / 4) - Math.floor(y2 / 100) + Math.floor(y2 / 400) - 32045;
}

/** UTC midnight (epoch ms) of a Julian day number. */
export function julianDayToMs(jd: number): number {
  const a = jd + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return Date.UTC(year, month - 1, day);
}

/** Tabular civil Islamic calendar (Kuwaiti algorithm). 1 Muharram 1447H = 27 June 2025. */
export function estimate(ms: number): HijriDate {
  const jd = toJulianDay(ms);
  let l = jd - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  l = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) +
    Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l =
    l -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const month = Math.floor((24 * l) / 709);
  const day = l - Math.floor((709 * month) / 24);
  const year = 30 * n + j - 30;
  return { year, month, day };
}

function before(a: HijriDate, b: HijriDate): boolean {
  if (a.year !== b.year) return a.year < b.year;
  if (a.month !== b.month) return a.month < b.month;
  return a.day < b.day;
}

/** The Gregorian date (UTC midnight, epoch ms) with the same Hijri day and month one Hijri year later. */
export function addHijriYear(ms: number): number {
  const from = estimate(ms);
  const target: HijriDate = { year: from.year + 1, month: from.month, day: from.day };
  let jd = toJulianDay(ms) + 354;
  for (let i = 0; i < 5; i++) {
    const cur = estimate(julianDayToMs(jd));
    if (cur.year === target.year && cur.month === target.month && cur.day === target.day) break;
    if (before(cur, target)) jd = jd + 1;
    else jd = jd - 1;
  }
  return julianDayToMs(jd);
}

/** "D Month YYYYH". */
export function formatHijri(ms: number): string {
  const h = estimate(ms);
  const name = h.month >= 1 && h.month <= 12 ? MONTH_NAMES[h.month - 1] : "?";
  return `${h.day} ${name} ${h.year}H`;
}
