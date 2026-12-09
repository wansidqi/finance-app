// Persistence layer — the only file in this feature that talks to the DB.
// backend-v2 kept this in Cloudflare KV ("last good value per state"); here it
// is two MySQL tables with the same semantics: a successful refresh overwrites
// a state's row, a failed refresh leaves existing rows untouched, and reads
// never reason about staleness (the monthly scheduler drives refreshes).
// Global reference data, so no user_id column.
import { query } from "../../shared/db";
import type { TableDef } from "../../shared/crud";
import { STATE_KEYS } from "./nisab.states";

export const nisabStateRatesTable: TableDef = {
  name: "nisab_state_rates",
  writable: [],
  ddl: `CREATE TABLE IF NOT EXISTS nisab_state_rates (
  state VARCHAR(50) PRIMARY KEY,
  zakat_agency VARCHAR(255) NOT NULL DEFAULT '',
  nisab_rm DECIMAL(12,2) NOT NULL,
  gold_uruf_worn_grams DECIMAL(8,2) NULL,
  source_url VARCHAR(1024) NOT NULL DEFAULT '',
  as_of VARCHAR(7) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};

// Replaces the KV "nisab:meta:lastRefreshedMonth" key.
export const nisabMetaTable: TableDef = {
  name: "nisab_meta",
  writable: [],
  ddl: `CREATE TABLE IF NOT EXISTS nisab_meta (
  meta_key VARCHAR(100) PRIMARY KEY,
  meta_value VARCHAR(255) NOT NULL
)`,
};

export interface StateNisab {
  state: string;
  zakatAgency: string;
  nisabRM: number;
  goldUrufWornGrams: number | null;
  sourceUrl: string;
  asOf: string;
}

const LAST_REFRESHED_MONTH_KEY = "lastRefreshedMonth";

interface RateRow {
  state: string;
  zakat_agency: string;
  nisab_rm: string | number;
  gold_uruf_worn_grams: string | number | null;
  source_url: string;
  as_of: string;
}

export async function getAllCachedStates(): Promise<StateNisab[]> {
  const rows = (await query("SELECT * FROM nisab_state_rates")) as RateRow[];
  return rows.map((r) => ({
    state: r.state,
    zakatAgency: r.zakat_agency,
    nisabRM: Number(r.nisab_rm), // DECIMAL may come back as a string
    goldUrufWornGrams: r.gold_uruf_worn_grams === null ? null : Number(r.gold_uruf_worn_grams),
    sourceUrl: r.source_url,
    asOf: r.as_of,
  }));
}

export async function setCachedStates(states: StateNisab[]): Promise<void> {
  const known = states.filter((s) => (STATE_KEYS as readonly string[]).includes(s.state));
  for (const s of known) {
    const values = {
      state: s.state,
      zakat_agency: s.zakatAgency,
      nisab_rm: s.nisabRM,
      gold_uruf_worn_grams: s.goldUrufWornGrams,
      source_url: s.sourceUrl,
      as_of: s.asOf,
    };
    await query("INSERT INTO nisab_state_rates SET ? ON DUPLICATE KEY UPDATE ?", [values, values]);
  }
}

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7); // "YYYY-MM"
}

/** True unless a refresh has already completed for the current calendar month — guards against the scheduler ticking repeatedly, or a manual re-trigger, forcing a redundant Gemini call in the same month. */
export async function isRefreshDueThisMonth(): Promise<boolean> {
  const rows = (await query("SELECT meta_value FROM nisab_meta WHERE meta_key = ? LIMIT 1", [
    LAST_REFRESHED_MONTH_KEY,
  ])) as { meta_value: string }[];
  return rows.length === 0 || rows[0].meta_value !== currentMonthKey();
}

export async function markRefreshedThisMonth(): Promise<void> {
  const value = currentMonthKey();
  await query("INSERT INTO nisab_meta SET ? ON DUPLICATE KEY UPDATE meta_value = ?", [
    { meta_key: LAST_REFRESHED_MONTH_KEY, meta_value: value },
    value,
  ]);
}
