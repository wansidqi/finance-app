import { getDb } from "./db";
import { shouldUseLocalReads } from "./data-source";
import * as remote from "./remote/capture";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";

/** A cash allocation a transaction can move: one line of an account. */
export type LinkableAccount = {
  allocation_id: number;
  asset_id: number;
  account_name: string;
  account_platform: string | null;
  label: string;
  is_mine: boolean;
  /** The account's default (payment) line. */
  is_default: boolean;
  /**
   * The default line goes by the account's name ("Maybank Savings"), since
   * picking the account means picking it; other lines add their own label
   * ("Touch 'n Go eWallet · Savings").
   */
  display_name: string;
};

/**
 * Cash allocations of active accounts, each account's default line first.
 * Gold, stocks and crypto are valued by quantity and price, not moved by
 * payments, so they can't be linked.
 */
export async function getLinkableAccounts(): Promise<LinkableAccount[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getLinkableAccounts();
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback(); // serve the mirror copy below
    }
  }
  const db = await getDb();
  const rows = await db.getAllAsync<{
    allocation_id: number;
    asset_id: number;
    account_name: string;
    account_platform: string | null;
    label: string;
    is_mine: number;
    is_default: number;
  }>(
    `SELECT a.id AS allocation_id, a.asset_id, s.name AS account_name, s.platform AS account_platform,
            a.label, a.is_mine, a.is_default
     FROM asset_allocations a JOIN assets s ON s.id = a.asset_id
     WHERE s.status = 'ACTIVE' AND COALESCE(a.category, 'CASH') = 'CASH' AND a.use_live_gold_price = 0
     ORDER BY s.name COLLATE NOCASE, a.asset_id, a.is_default DESC, a.created_at, a.id`,
  );
  return rows.map((r) => {
    const label = (r.label ?? "").trim();
    const named = label && label.toLowerCase() !== r.account_name.toLowerCase();
    return {
      ...r,
      label,
      is_mine: !!r.is_mine,
      is_default: !!r.is_default,
      display_name: r.is_default
        ? r.account_name
        : `${r.account_name} · ${named ? label : "unnamed line"}`,
    };
  });
}

/**
 * The line a payment for this account goes to: its default line, or — if the
 * default isn't a cash line that can move (e.g. ASB units, live gold) — its
 * first cash line. Null when the account has no cash line at all.
 */
export function paymentLine(accounts: LinkableAccount[], assetId: number): LinkableAccount | null {
  const lines = accounts.filter((a) => a.asset_id === assetId);
  return lines.find((a) => a.is_default) ?? lines[0] ?? null;
}

/**
 * Remembers that alerts from this app naming this card/account (or none: '')
 * belong to this allocation. Server-only passthrough (retirement phase 2b
 * chunk 3): the server owns the rules now (POST /api/capture/rules/learn).
 * Preseed/signed-out calls 401 and are swallowed by the caller's try/catch
 * (learnFromLinkedTransaction) — the transaction is already saved.
 */
export async function learnAccountRule(sourceApp: string, hint: string | null, allocationId: number): Promise<void> {
  return remote.learnAccountRule(sourceApp, hint, allocationId);
}

export type AccountMatch = { allocation_id: number; via: "rule" | "name" };

export type AccountCaptureRule = { source_app: string; account_hint: string };

/** Payment-alert rules that send an app's alerts to one of this account's lines. */
export async function getCaptureRulesForAccount(assetId: number): Promise<AccountCaptureRule[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getCaptureRulesForAccount(assetId);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback(); // serve the mirror copy below
    }
  }
  const db = await getDb();
  return db.getAllAsync<AccountCaptureRule>(
    `SELECT source_app, account_hint FROM capture_account_rules
     WHERE allocation_id IN (SELECT id FROM asset_allocations WHERE asset_id = ?)
     ORDER BY source_app, account_hint`,
    assetId,
  );
}
