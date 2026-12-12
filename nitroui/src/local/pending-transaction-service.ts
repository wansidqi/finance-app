import * as remote from "./remote/capture";

/**
 * The capture log. The server keeps this log (it writes it when it ingests a
 * raw alert at POST /api/capture/events) and these read/prune functions are
 * remote-only passthroughs to it (retirement phase 2b chunk 3). The local
 * logCapture/markCapture* writers are gone with the device-mode recorder —
 * nothing on-device parses or records alerts anymore. Alerts captured while
 * signed out/offline stay in the native queue (not acked) and retry after
 * sign-in, so the server-side log still ends up with them, deferred not lost.
 *
 * The table name on the server keeps its original shape from when captures
 * waited for review (pending_transactions).
 */
export interface CaptureLogEntry {
  id: number;
  source: string;
  source_label: string | null;
  type: "income" | "expense";
  amount: number;
  merchant: string | null;
  occurred_at: string;
  raw_text: string | null;
  source_app: string | null;
  account_hint: string | null;
  /** 'pending' until recorded, then 'accepted'. */
  status: string;
  transaction_id: number | null;
  created_at: string;
}

/** Captures logged after the given id (dev capture test). */
export async function getCapturesAfter(id: number): Promise<CaptureLogEntry[]> {
  return remote.getCapturesAfter(id);
}

export async function getLastCaptureId(): Promise<number> {
  return remote.getLastCaptureId();
}

/**
 * Log rows only exist to block duplicates; after 90 days the alert that
 * produced them is long gone, so they can go. Unrecorded ones are kept so a
 * failed recording can be retried. (Pruned server-side.)
 */
export async function pruneCaptureLog(): Promise<void> {
  return remote.pruneCaptureLog();
}
