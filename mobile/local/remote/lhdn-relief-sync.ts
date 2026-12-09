import { TaxReliefCategoryKey } from "@/interface/tax-relief";
import { serverGet, serverPost } from "../server-api";

// Same shapes as lhdn-relief-sync-service (redeclared: this file must not import the service).
export interface LhdnReliefDiff {
  category_key: TaxReliefCategoryKey;
  current_cap: number;
  scraped_amount: number;
}

export interface LhdnSyncResult {
  checked_at: string;
  diffs: LhdnReliefDiff[];
  unmatched: TaxReliefCategoryKey[];
}

export interface LhdnSyncState {
  lastCheckedAt: string | null;
  pendingDiffs: LhdnReliefDiff[];
  unmatched: TaxReliefCategoryKey[];
  lastError: string | null;
}

function toDiff(d: any): LhdnReliefDiff {
  return {
    category_key: d.category_key,
    current_cap: Number(d.current_cap),
    scraped_amount: Number(d.scraped_amount),
  };
}

function toResult(r: any): LhdnSyncResult {
  return { checked_at: r.checked_at, diffs: (r.diffs ?? []).map(toDiff), unmatched: r.unmatched ?? [] };
}

/**
 * The server fetches the LHDN page itself, and a check always records its outcome there (there is
 * no read-only check), so this and runAndRecordSyncCheck are the same call in server mode.
 */
export async function checkForUpdates(year: number): Promise<LhdnSyncResult> {
  return runAndRecordSyncCheck(year);
}

export async function getSyncState(): Promise<LhdnSyncState> {
  const s = await serverGet<any>("/api/tax-relief/sync");
  return {
    lastCheckedAt: s.last_checked_at ?? null,
    pendingDiffs: (s.pending_diffs ?? []).map(toDiff),
    unmatched: s.unmatched ?? [],
    lastError: s.last_error ?? null,
  };
}

/** The server works out whether the 90-day interval has passed (`due`). */
export async function shouldRunScheduledCheck(): Promise<boolean> {
  const s = await serverGet<any>("/api/tax-relief/sync");
  return Boolean(s.due);
}

/** Like the device version, never throws: a failed check comes back empty (the server records the error itself when it is the LHDN fetch that failed). */
export async function runAndRecordSyncCheck(year: number): Promise<LhdnSyncResult> {
  try {
    return toResult(await serverPost(`/api/tax-relief/years/${year}/sync/check`));
  } catch {
    return { checked_at: new Date().toISOString(), diffs: [], unmatched: [] };
  }
}

export async function applySyncDiffs(year: number, categoryKeys: TaxReliefCategoryKey[]): Promise<void> {
  await serverPost(`/api/tax-relief/years/${year}/sync/apply`, { category_keys: categoryKeys });
}

export async function dismissPendingDiffs(): Promise<void> {
  await serverPost("/api/tax-relief/sync/dismiss");
}
