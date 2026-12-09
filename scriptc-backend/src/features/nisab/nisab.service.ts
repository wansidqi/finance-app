// Business logic for the nisab feature — orchestrates the model and the Gemini
// client, and owns the domain rule for what counts as "trusted" (isScraped).
// No req/res objects here; nisab.controller.ts is the only HTTP-aware file.
import { config } from "../../shared/config";
import { fetchReferenceNisab } from "./nisab.bnm-reference";
import { fetchNisabFromGemini } from "./nisab.gemini-client";
import { getAllCachedStates, isRefreshDueThisMonth, markRefreshedThisMonth, setCachedStates } from "./nisab.model";
import { STATIC_NISAB_FALLBACK } from "./nisab.static-fallback";
import { STATE_LABELS, type StateKey } from "./nisab.states";

export interface NisabStateView {
  state: string;
  zakatAgency: string;
  nisabRM: number;
  goldUrufWornGrams: number | null;
  sourceUrl: string;
  // Trust signal: whether Gemini's grounded search cited a real source for this
  // figure. Named isScraped for wire compatibility with what mobile consumes.
  isScraped: boolean;
  asOf: string;
}

/** Every jurisdiction currently cached, shaped for the API response — a jurisdiction with no cached figure is simply omitted (mobile falls back to PPZ, then "unavailable"). */
/**
 * The cache with the hand-collected snapshot filling every state the cache has no row for (a
 * cached figure always wins). Internal tier for zakat; the public endpoint above stays
 * cache-only so "empty" still means "cold".
 */
export async function getAllStatesWithFallback(): Promise<NisabStateView[]> {
  const out = await getAllStates();
  const have = new Set(out.map((s) => s.state));
  for (const f of STATIC_NISAB_FALLBACK) {
    if (have.has(f.state)) continue;
    out.push({
      state: f.state,
      zakatAgency: f.zakatAgency,
      nisabRM: f.nisabRM,
      goldUrufWornGrams: f.goldUrufWornGrams,
      sourceUrl: f.sourceUrl === null ? "" : f.sourceUrl,
      isScraped: f.sourceUrl !== null,
      asOf: f.asOf,
    });
  }
  return out;
}

export async function getAllStates(): Promise<NisabStateView[]> {
  const cached = await getAllCachedStates();
  return cached.map((entry) => ({
    state: entry.state,
    zakatAgency: entry.zakatAgency || STATE_LABELS[entry.state as StateKey] || entry.state,
    nisabRM: entry.nisabRM,
    goldUrufWornGrams: entry.goldUrufWornGrams,
    sourceUrl: entry.sourceUrl,
    isScraped: entry.sourceUrl !== "",
    asOf: entry.asOf,
  }));
}

export interface RefreshResult {
  ran: boolean;
  reason: string;
  statesUpdated?: number;
}

/** Refreshes the nisab cache if due this month. `force` skips the due-check — used by the authenticated manual-trigger route, never by the scheduler. */
export async function refreshNisabCache(force = false): Promise<RefreshResult> {
  if (!force && !(await isRefreshDueThisMonth())) {
    return { ran: false, reason: "already refreshed this month" };
  }
  if (!config.googleAiApiKey) {
    return { ran: false, reason: "GOOGLE_AI_API_KEY is not configured" };
  }

  const referenceNisab = await fetchReferenceNisab();
  const states = await fetchNisabFromGemini(config.googleAiApiKey, referenceNisab);

  await setCachedStates(states);
  await markRefreshedThisMonth();

  return { ran: true, reason: "refreshed", statesUpdated: states.length };
}

const SCHEDULE_CHECK_MS = 6 * 60 * 60 * 1000; // every 6h

/**
 * Replaces backend-v2's Cloudflare Cron Trigger ("0 3 1 * *"). A plain
 * interval that calls refreshNisabCache(); the isRefreshDueThisMonth check
 * inside makes extra ticks (or multiple instances) harmless: at most one
 * real Gemini call per calendar month once a refresh has succeeded.
 */
export function startNisabScheduler(): void {
  const tick = () => {
    refreshNisabCache().catch((err) => {
      console.error("scheduled nisab refresh failed:", err);
    });
  };
  tick();
  setInterval(tick, SCHEDULE_CHECK_MS);
}
