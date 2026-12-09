// Ported from mobile/local/nisab-static-fallback.ts: hand-collected snapshot (2026-08-31) for all
// 14 jurisdictions, see mobile/local/SCRAPING.md for where each figure came from. Used only to
// fill states the nisab cache has no row for (cold database, partial refresh); a cached value
// always wins. Perlis and Sarawak have no confirmed source page (sourceUrl null).
import type { StateKey } from "./nisab.states";

export interface StaticNisab {
  state: StateKey;
  zakatAgency: string;
  nisabRM: number;
  goldUrufWornGrams: number | null;
  sourceUrl: string | null;
  asOf: string;
}

export const STATIC_NISAB_FALLBACK: StaticNisab[] = [
  { state: "selangor", zakatAgency: "Lembaga Zakat Selangor (LZS)", nisabRM: 38748.0, goldUrufWornGrams: null, sourceUrl: "https://www.zakatselangor.com.my/", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "wp_kl_putrajaya_labuan", zakatAgency: "Pusat Pungutan Zakat (PPZ-MAIWP)", nisabRM: 33996.0, goldUrufWornGrams: null, sourceUrl: "https://zakat2u.com.my/", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "johor", zakatAgency: "Majlis Agama Islam Johor (MAIJ)", nisabRM: 45825.48, goldUrufWornGrams: null, sourceUrl: "https://www.maij.gov.my/", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "kedah", zakatAgency: "Lembaga Zakat Negeri Kedah (LZNK)", nisabRM: 32871.27, goldUrufWornGrams: null, sourceUrl: "https://www.lznk.com.my/", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "kelantan", zakatAgency: "Majlis Agama Islam dan Adat Istiadat Melayu Kelantan (MAIK)", nisabRM: 37401.0, goldUrufWornGrams: null, sourceUrl: "https://zakat.e-maik.my/v8/kalkulator/zakat_pendapatan.php", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "melaka", zakatAgency: "Pusat Zakat Melaka", nisabRM: 40092.42, goldUrufWornGrams: null, sourceUrl: "https://www.izakat.com/nisab_dashboard.php", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "negeri_sembilan", zakatAgency: "Majlis Agama Islam Negeri Sembilan (MAINS)", nisabRM: 33880.36, goldUrufWornGrams: null, sourceUrl: "https://portal.mains.gov.my/", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "pahang", zakatAgency: "Zakat Pahang", nisabRM: 40092.42, goldUrufWornGrams: null, sourceUrl: "https://zakatpahang.my/arkib-nisab/", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "perak", zakatAgency: "Majlis Agama Islam dan Adat Melayu Perak (MAIPk / ZAPAR)", nisabRM: 46954.31, goldUrufWornGrams: null, sourceUrl: "https://zapar.com.my/index.php/nisab", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "perlis", zakatAgency: "Majlis Agama Islam dan Adat Istiadat Melayu Perlis (MAIPs)", nisabRM: 45825.48, goldUrufWornGrams: null, sourceUrl: null, asOf: "2026-08-31T00:00:00.000Z" },
  { state: "pulau_pinang", zakatAgency: "Zakat Pulau Pinang (MAINPP)", nisabRM: 33890.0, goldUrufWornGrams: null, sourceUrl: "https://zakat.mainpp.gov.my", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "sabah", zakatAgency: "Pusat Zakat Sabah", nisabRM: 36979.0, goldUrufWornGrams: null, sourceUrl: "https://appszakat.sabah.gov.my/zakat/kalkulatorPendapatan.php", asOf: "2026-08-31T00:00:00.000Z" },
  { state: "sarawak", zakatAgency: "Tabung Baitulmal Sarawak (TBS)", nisabRM: 38398.0, goldUrufWornGrams: null, sourceUrl: null, asOf: "2026-08-31T00:00:00.000Z" },
  { state: "terengganu", zakatAgency: "Majlis Agama Islam dan Adat Istiadat Melayu Terengganu (MAIDAM)", nisabRM: 47685.52, goldUrufWornGrams: null, sourceUrl: "https://ezakat.maidam.gov.my/online/", asOf: "2026-08-31T00:00:00.000Z" },
];

export function getStaticFallbackFor(state: string): StaticNisab | null {
  const found = STATIC_NISAB_FALLBACK.find((r) => r.state === state);
  return found === undefined ? null : found;
}
