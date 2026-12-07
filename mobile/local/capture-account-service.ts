import { getDb } from "./db";
import { updateTransaction } from "./transaction-service";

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
 * first cash line of the user's own, else its first cash line. Null when the
 * account has no cash line at all.
 */
export function paymentLine(accounts: LinkableAccount[], assetId: number): LinkableAccount | null {
  const lines = accounts.filter((a) => a.asset_id === assetId);
  return lines.find((a) => a.is_default) ?? lines.find((a) => a.is_mine) ?? lines[0] ?? null;
}

type Rule = { source_app: string; account_hint: string; allocation_id: number; asset_id: number | null };

/**
 * Remembers that alerts from this app naming this card/account (or none: '')
 * belong to this allocation. If it is its account's default line, the rule
 * remembers the account instead, so it follows the default if that changes.
 */
export async function learnAccountRule(sourceApp: string, hint: string | null, allocationId: number): Promise<void> {
  const db = await getDb();
  const line = await db.getFirstAsync<{ asset_id: number; is_default: number }>(
    "SELECT asset_id, is_default FROM asset_allocations WHERE id = ?",
    allocationId,
  );
  if (!line) return;
  await db.runAsync(
    `INSERT INTO capture_account_rules (source_app, account_hint, allocation_id, asset_id) VALUES (?, ?, ?, ?)
     ON CONFLICT (source_app, account_hint)
     DO UPDATE SET allocation_id = excluded.allocation_id, asset_id = excluded.asset_id,
                   updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    sourceApp,
    hint ?? "",
    allocationId,
    line.is_default ? line.asset_id : null,
  );
}

export type AccountMatch = { allocation_id: number; via: "rule" | "name" };

// Words in an app or card name that say nothing about which bank it is.
const GENERIC_WORDS = /\b(dev|ewallet|e-wallet|wallet|bank|banking|berhad|bhd|mobile|online|app|my|the|visa|mastercard|debit|card)\b/gi;

/**
 * Which account line a captured payment belongs to, or null when it can't be
 * told with confidence (it is then recorded without one and flagged).
 *
 * 1. A rule learned from the user's own choices for this app + card digits.
 *    An alert naming a card the user hasn't linked yet, from an app that has
 *    other cards linked, is NOT guessed: it may be a different account.
 * 2. Otherwise, the one account whose name or platform contains the app's name
 *    ("CIMB OCTO" → "CIMB Current"), when exactly one does — its default line.
 */
export async function suggestAccount(
  sourceApp: string | null,
  hint: string | null,
  sourceLabel: string | null,
  options: { allowNameGuess: boolean },
): Promise<AccountMatch | null> {
  const accounts = await getLinkableAccounts();

  if (sourceApp) {
    const db = await getDb();
    const rules = (
      await db.getAllAsync<Rule>(
        "SELECT source_app, account_hint, allocation_id, asset_id FROM capture_account_rules WHERE source_app = ?",
        sourceApp,
      )
    )
      .map((r) => ({ ...r, target: ruleTarget(accounts, r) }))
      .filter((r): r is typeof r & { target: number } => r.target != null);

    if (rules.length > 0) {
      const generic = rules.find((r) => r.account_hint === "");
      if (hint) {
        const exact = rules.find((r) => r.account_hint === hint);
        if (exact) return { allocation_id: exact.target, via: "rule" };
        if (rules.some((r) => r.account_hint !== "")) return null;
        return generic ? { allocation_id: generic.target, via: "rule" } : null;
      }
      if (generic) return { allocation_id: generic.target, via: "rule" };
      const targets = new Set(rules.map((r) => r.target));
      return targets.size === 1 ? { allocation_id: rules[0].target, via: "rule" } : null;
    }
  }

  if (!options.allowNameGuess || !sourceLabel) return null;
  const token = sourceLabel
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(GENERIC_WORDS, " ")
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .find((w) => w.length >= 3);
  if (!token) return null;

  const matchingAccounts = new Set(
    accounts
      .filter((a) => `${a.account_name} ${a.account_platform ?? ""}`.toLowerCase().includes(token))
      .map((a) => a.asset_id),
  );
  if (matchingAccounts.size !== 1) return null;
  const line = paymentLine(accounts, [...matchingAccounts][0]);
  return line ? { allocation_id: line.allocation_id, via: "name" } : null;
}

/** The allocation a rule points at now: the account's current payment line, or the exact line taught. */
function ruleTarget(accounts: LinkableAccount[], rule: Rule): number | null {
  if (rule.asset_id != null) return paymentLine(accounts, rule.asset_id)?.allocation_id ?? null;
  return accounts.some((a) => a.allocation_id === rule.allocation_id) ? rule.allocation_id : null;
}

/**
 * After the user links an account for one captured transaction: links every
 * other one from the same app still waiting for an account, where the rules
 * now give a confident match. Returns how many were linked.
 */
export async function backfillAccounts(sourceApp: string): Promise<number> {
  const db = await getDb();
  const waiting = await db.getAllAsync<{ id: number; capture_hint: string | null }>(
    "SELECT id, capture_hint FROM transactions WHERE attention = 'needs_account' AND allocation_id IS NULL AND capture_app = ?",
    sourceApp,
  );
  let linked = 0;
  for (const t of waiting) {
    const match = await suggestAccount(sourceApp, t.capture_hint, null, { allowNameGuess: false });
    if (!match) continue;
    await updateTransaction(t.id, { allocation_id: match.allocation_id, attention: null });
    linked++;
  }
  return linked;
}
