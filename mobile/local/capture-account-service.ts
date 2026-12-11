import { getDb } from "./db";
import { isServerMode, shouldUseLocalReads } from "./data-source";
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

type Rule = { source_app: string; account_hint: string; allocation_id: number; asset_id: number | null };

/**
 * Remembers that alerts from this app naming this card/account (or none: '')
 * belong to this allocation. If it is its account's default line, the rule
 * remembers the account instead, so it follows the default if that changes.
 */
export async function learnAccountRule(sourceApp: string, hint: string | null, allocationId: number): Promise<void> {
  if (isServerMode()) return remote.learnAccountRule(sourceApp, hint, allocationId);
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

/**
 * Bank and e-wallet apps by what their app or card is called on the phone
 * (often not the bank's name: Maybank's app is MAE, Touch 'n Go's is TNG
 * eWallet), and what an account for it is likely called (compared with
 * letters and digits only: "Touch 'n Go" → "touchngo").
 */
const PROVIDERS: { app: RegExp; names: string[] }[] = [
  { app: /maybank|\bmae\b|m2u/i, names: ["maybank", "mae"] },
  { app: /cimb|\bocto\b/i, names: ["cimb"] },
  { app: /touch ?'?n ?go|\btng|tngdigital/i, names: ["touchngo", "tng"] },
  { app: /public ?bank|\bpbe\b|pb ?engage/i, names: ["publicbank", "pbe"] },
  { app: /\brhb/i, names: ["rhb"] },
  { app: /hong ?leong|\bhlb\b/i, names: ["hongleong", "hlb"] },
  { app: /ambank|amonline/i, names: ["ambank"] },
  { app: /bank ?islam|\bbimb\b/i, names: ["bankislam", "bimb"] },
  { app: /\bbsn\b|mybsn/i, names: ["bsn"] },
  { app: /rakyat/i, names: ["rakyat"] },
  { app: /muamalat/i, names: ["muamalat"] },
  { app: /affin/i, names: ["affin"] },
  { app: /alliance/i, names: ["alliance"] },
  { app: /\buob\b/i, names: ["uob"] },
  { app: /ocbc/i, names: ["ocbc"] },
  { app: /hsbc/i, names: ["hsbc"] },
  { app: /standard ?chartered|\bscb\b/i, names: ["standardchartered"] },
  { app: /gx ?bank/i, names: ["gxbank"] },
  { app: /aeon ?bank/i, names: ["aeonbank"] },
  { app: /boost/i, names: ["boost"] },
  { app: /bigpay/i, names: ["bigpay"] },
  { app: /shopee/i, names: ["shopeepay", "shopee"] },
  { app: /grab/i, names: ["grab"] },
  { app: /setel/i, names: ["setel"] },
  { app: /tabung ?haji/i, names: ["tabunghaji"] },
];

// Words in an app or card name that say nothing about which bank it is.
const GENERIC_WORDS = /\b(dev|ewallet|e-wallet|wallet|bank|banking|berhad|bhd|mobile|online|app|my|the|visa|mastercard|debit|credit|card)\b/gi;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Which account line a captured payment goes to, or null when none of the
 * user's accounts is that app's: a payment from an app they keep no account
 * for (Grab, say) is recorded with no account and moves no balance. A wrong
 * pick is fixed by editing the transaction, which also teaches the app.
 *
 * 1. A rule learned from the user's own choices for this app + card digits.
 * 2. The account named after the app or card ("MAE" → "Maybank Savings",
 *    "CIMB OCTO" → "CIMB Current"), its default line.
 */
export async function suggestAccount(
  sourceApp: string | null,
  hint: string | null,
  sourceLabel: string | null,
): Promise<AccountMatch | null> {
  if (isServerMode()) return remote.suggestAccount(sourceApp, hint, sourceLabel);
  const accounts = await getLinkableAccounts();
  if (accounts.length === 0) return null;

  const ruled = sourceApp ? await ruleMatch(accounts, sourceApp, hint) : null;
  if (ruled != null) return { allocation_id: ruled, via: "rule" };

  const named = namedAccounts(accounts, sourceApp, sourceLabel);
  if (named.length > 0) {
    const assetId = named.length === 1 ? named[0] : ((await mostRecentAccount(accounts, named)) ?? named[0]);
    const line = paymentLine(accounts, assetId);
    if (line) return { allocation_id: line.allocation_id, via: "name" };
  }

  return null;
}

/** The line a rule for this app + card gives, if any. A card with its own rule wins over the app's general one. */
async function ruleMatch(accounts: LinkableAccount[], sourceApp: string, hint: string | null): Promise<number | null> {
  const db = await getDb();
  const rules = (
    await db.getAllAsync<Rule>(
      "SELECT source_app, account_hint, allocation_id, asset_id FROM capture_account_rules WHERE source_app = ?",
      sourceApp,
    )
  )
    .map((r) => ({ ...r, target: ruleTarget(accounts, r) }))
    .filter((r): r is typeof r & { target: number } => r.target != null);
  if (rules.length === 0) return null;

  if (hint) {
    const exact = rules.find((r) => r.account_hint === hint);
    if (exact) return exact.target;
  }
  const generic = rules.find((r) => r.account_hint === "");
  if (generic) return generic.target;
  const targets = new Set(rules.map((r) => r.target));
  return targets.size === 1 ? rules[0].target : null;
}

/** Accounts (asset ids) whose name or platform names the app or card the alert came from. */
function namedAccounts(accounts: LinkableAccount[], sourceApp: string | null, sourceLabel: string | null): number[] {
  const accountText = (a: LinkableAccount) => squash(`${a.account_name} ${a.account_platform ?? ""}`);
  const matching = (names: string[]) => [
    ...new Set(accounts.filter((a) => names.some((n) => accountText(a).includes(n))).map((a) => a.asset_id)),
  ];

  const said = `${sourceLabel ?? ""} ${sourceApp ?? ""}`;
  const provider = PROVIDERS.find((p) => p.app.test(said));
  if (provider) {
    const found = matching(provider.names);
    if (found.length > 0) return found;
  }

  // An app not on the list: its first meaningful word ("Kenanga Digital" → "kenanga").
  const token = (sourceLabel ?? "")
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(GENERIC_WORDS, " ")
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .map(squash)
    .find((w) => w.length >= 3);
  return token ? matching([token]) : [];
}

/** Of these accounts (default: all), the one a transaction was last recorded against. */
async function mostRecentAccount(accounts: LinkableAccount[], among?: number[]): Promise<number | null> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ allocation_id: number }>(
    `SELECT allocation_id FROM transactions WHERE allocation_id IS NOT NULL
     ORDER BY occurred_at DESC, id DESC LIMIT 50`,
  );
  for (const r of rows) {
    const assetId = accounts.find((a) => a.allocation_id === r.allocation_id)?.asset_id;
    if (assetId != null && (!among || among.includes(assetId))) return assetId;
  }
  return null;
}

/** The allocation a rule points at now: the account's current payment line, or the exact line taught. */
function ruleTarget(accounts: LinkableAccount[], rule: Rule): number | null {
  if (rule.asset_id != null) return paymentLine(accounts, rule.asset_id)?.allocation_id ?? null;
  return accounts.some((a) => a.allocation_id === rule.allocation_id) ? rule.allocation_id : null;
}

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
