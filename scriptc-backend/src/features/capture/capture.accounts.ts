import type { Row } from "../../shared/crud";
import { decryptText } from "../../shared/crypto-box";
import { query } from "../../shared/db";
import type { Q } from "../../shared/db";

// Ported from mobile/local/capture-account-service.ts. Which of the user's accounts an alert
// belongs to: a rule learned from their own choices, else the account named after the app or
// card. All queries are scoped by userId.

/** A cash allocation a transaction can move: one line of an account. */
export interface LinkableAccount {
  allocation_id: number;
  asset_id: number;
  account_name: string;
  account_platform: string | null;
  label: string;
  is_mine: boolean;
  /** The account's default (payment) line. */
  is_default: boolean;
  /** The default line goes by the account's name; other lines add their own label. */
  display_name: string;
}

/**
 * Cash lines of active accounts, each account's default line first. Gold, stocks and crypto are
 * valued by quantity and price, not moved by payments, so they cannot be linked.
 */
export async function getLinkableAccounts(userId: string, q: Q = query): Promise<LinkableAccount[]> {
  const rows = (await q(
    `SELECT a.id AS allocation_id, a.asset_id, s.name AS account_name, s.platform AS account_platform,
            a.label, a.is_mine, a.is_default, a.created_at AS sort_created_at
     FROM asset_allocations a JOIN assets s ON s.id = a.asset_id AND s.user_id = a.user_id
     WHERE a.user_id = ? AND s.status = 'ACTIVE' AND COALESCE(a.category, 'CASH') = 'CASH' AND a.use_live_gold_price = 0
     ORDER BY a.asset_id, a.is_default DESC, a.created_at, a.id`,
    [userId],
  )) as Row[];
  const decorated = rows.map((r) => {
    const label = r.label === null ? "" : (r.label as string).trim();
    // Account name/platform may be sealed at rest (assets.encryptedColumns).
    const accountName = decryptText(r.account_name as string);
    const named = label !== "" && label.toLowerCase() !== accountName.toLowerCase();
    const isDefault = r.is_default === 1;
    const account: LinkableAccount = {
      allocation_id: r.allocation_id as number,
      asset_id: r.asset_id as number,
      account_name: accountName,
      account_platform: r.account_platform === null ? null : decryptText(r.account_platform as string),
      label,
      is_mine: r.is_mine === 1,
      is_default: isDefault,
      display_name: isDefault ? accountName : accountName + " · " + (named ? label : "unnamed line"),
    };
    return { account, created: r.sort_created_at === null || r.sort_created_at === undefined ? "" : String(r.sort_created_at) };
  });
  // The old SQL ORDER BY s.name cannot run on sealed names; sort after decrypting
  // (name case-insensitively, then asset, default line first, oldest first).
  decorated.sort((x, y) => {
    const a = x.account;
    const b = y.account;
    const an = a.account_name.toLowerCase();
    const bn = b.account_name.toLowerCase();
    if (an < bn) return -1;
    if (an > bn) return 1;
    if (a.asset_id !== b.asset_id) return a.asset_id - b.asset_id;
    if (a.is_default !== b.is_default) return a.is_default ? -1 : 1;
    if (x.created !== y.created) return x.created < y.created ? -1 : 1;
    return a.allocation_id - b.allocation_id;
  });
  return decorated.map((d) => d.account);
}

/** The line a payment for this account goes to: its default line, else its first cash line. */
export function paymentLine(accounts: LinkableAccount[], assetId: number): LinkableAccount | null {
  const lines = accounts.filter((a) => a.asset_id === assetId);
  for (const l of lines) if (l.is_default) return l;
  return lines.length > 0 ? lines[0] : null;
}

interface Rule {
  source_app: string;
  account_hint: string;
  allocation_id: number;
  asset_id: number | null;
}

/**
 * Remembers that alerts from this app naming this card/account (or none: '') belong to this
 * line. If it is its account's default line the rule remembers the account instead, so it
 * follows the default if that changes.
 */
export async function learnAccountRule(userId: string, sourceApp: string, hint: string | null, allocationId: number): Promise<void> {
  const lines = (await query("SELECT asset_id, is_default FROM asset_allocations WHERE id = ? AND user_id = ?", [allocationId, userId])) as Row[];
  if (lines.length === 0) return;
  await query(
    `INSERT INTO capture_account_rules (user_id, source_app, account_hint, allocation_id, asset_id) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE allocation_id = VALUES(allocation_id), asset_id = VALUES(asset_id)`,
    [userId, sourceApp, hint === null ? "" : hint, allocationId, lines[0].is_default === 1 ? lines[0].asset_id : null],
  );
}

export interface AccountMatch {
  allocation_id: number;
  via: string; // "rule" | "name"
}

/**
 * Bank and e-wallet apps by what their app or card is called on the phone (Maybank's app is MAE,
 * Touch 'n Go's is TNG eWallet), and what an account for it is likely called (letters and digits
 * only: "Touch 'n Go" -> "touchngo").
 */
const PROVIDER_APPS: RegExp[] = [
  /maybank|\bmae\b|m2u/i, /cimb|\bocto\b/i, /touch ?'?n ?go|\btng|tngdigital/i, /public ?bank|\bpbe\b|pb ?engage/i,
  /\brhb/i, /hong ?leong|\bhlb\b/i, /ambank|amonline/i, /bank ?islam|\bbimb\b/i, /\bbsn\b|mybsn/i, /rakyat/i,
  /muamalat/i, /affin/i, /alliance/i, /\buob\b/i, /ocbc/i, /hsbc/i, /standard ?chartered|\bscb\b/i, /gx ?bank/i,
  /aeon ?bank/i, /boost/i, /bigpay/i, /shopee/i, /grab/i, /setel/i, /tabung ?haji/i,
];
const PROVIDER_NAMES: string[][] = [
  ["maybank", "mae"], ["cimb"], ["touchngo", "tng"], ["publicbank", "pbe"], ["rhb"], ["hongleong", "hlb"], ["ambank"],
  ["bankislam", "bimb"], ["bsn"], ["rakyat"], ["muamalat"], ["affin"], ["alliance"], ["uob"], ["ocbc"], ["hsbc"],
  ["standardchartered"], ["gxbank"], ["aeonbank"], ["boost"], ["bigpay"], ["shopeepay", "shopee"], ["grab"], ["setel"], ["tabunghaji"],
];

// Words in an app or card name that say nothing about which bank it is.
const GENERIC_WORDS = /\b(dev|ewallet|e-wallet|wallet|bank|banking|berhad|bhd|mobile|online|app|my|the|visa|mastercard|debit|credit|card)\b/gi;

function squash(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function ruleTarget(accounts: LinkableAccount[], rule: Rule): number {
  if (rule.asset_id !== null) {
    const line = paymentLine(accounts, rule.asset_id);
    return line === null ? -1 : line.allocation_id;
  }
  return accounts.some((a) => a.allocation_id === rule.allocation_id) ? rule.allocation_id : -1;
}

/** The line a rule for this app + card gives (-1 if none). A card with its own rule wins over the app's general one. */
async function ruleMatch(userId: string, accounts: LinkableAccount[], sourceApp: string, hint: string | null): Promise<number> {
  const raw = (await query("SELECT source_app, account_hint, allocation_id, asset_id FROM capture_account_rules WHERE user_id = ? AND source_app = ?", [userId, sourceApp])) as Row[];
  const rules: { hint: string; target: number }[] = [];
  for (const r of raw) {
    const target = ruleTarget(accounts, { source_app: sourceApp, account_hint: r.account_hint as string, allocation_id: r.allocation_id as number, asset_id: r.asset_id as number | null });
    if (target >= 0) rules.push({ hint: r.account_hint as string, target });
  }
  if (rules.length === 0) return -1;
  if (hint !== null) for (const r of rules) if (r.hint === hint) return r.target;
  for (const r of rules) if (r.hint === "") return r.target;
  const first = rules[0].target;
  return rules.every((r) => r.target === first) ? first : -1;
}

function accountsMatching(accounts: LinkableAccount[], names: string[]): number[] {
  const out: number[] = [];
  for (const a of accounts) {
    const text = squash(a.account_name + " " + (a.account_platform === null ? "" : a.account_platform));
    if (names.some((n) => text.includes(n)) && !out.includes(a.asset_id)) out.push(a.asset_id);
  }
  return out;
}

/** Accounts (asset ids) whose name or platform names the app or card the alert came from. */
function namedAccounts(accounts: LinkableAccount[], sourceApp: string | null, sourceLabel: string | null): number[] {
  const said = (sourceLabel === null ? "" : sourceLabel) + " " + (sourceApp === null ? "" : sourceApp);
  for (let i = 0; i < PROVIDER_APPS.length; i++) {
    if (!PROVIDER_APPS[i].test(said)) continue;
    const found = accountsMatching(accounts, PROVIDER_NAMES[i]);
    if (found.length > 0) return found;
    break;
  }
  // An app not on the list: its first meaningful word ("Kenanga Digital" -> "kenanga").
  const words = (sourceLabel === null ? "" : sourceLabel)
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(GENERIC_WORDS, " ")
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .map(squash);
  for (const w of words) if (w.length >= 3) return accountsMatching(accounts, [w]);
  return [];
}

/** Of these accounts, the one a transaction was last recorded against (-1 if none). */
async function mostRecentAccount(userId: string, accounts: LinkableAccount[], among: number[]): Promise<number> {
  const rows = (await query("SELECT allocation_id FROM transactions WHERE user_id = ? AND allocation_id IS NOT NULL ORDER BY occurred_at DESC, id DESC LIMIT 50", [userId])) as Row[];
  for (const r of rows) {
    for (const a of accounts) {
      if (a.allocation_id === r.allocation_id && among.includes(a.asset_id)) return a.asset_id;
    }
  }
  return -1;
}

/**
 * Which account line a captured payment goes to, or null when none of the user's accounts is that
 * app's (Grab, say, with no Grab account): then it moves no balance.
 * 1. A rule learned from the user's own choices for this app + card digits.
 * 2. The account named after the app or card, its default line.
 */
export async function suggestAccount(userId: string, sourceApp: string | null, hint: string | null, sourceLabel: string | null): Promise<AccountMatch | null> {
  const accounts = await getLinkableAccounts(userId);
  if (accounts.length === 0) return null;

  if (sourceApp !== null) {
    const ruled = await ruleMatch(userId, accounts, sourceApp, hint);
    if (ruled >= 0) return { allocation_id: ruled, via: "rule" };
  }

  const named = namedAccounts(accounts, sourceApp, sourceLabel);
  if (named.length > 0) {
    let assetId = named[0];
    if (named.length > 1) {
      const recent = await mostRecentAccount(userId, accounts, named);
      if (recent >= 0) assetId = recent;
    }
    const line = paymentLine(accounts, assetId);
    if (line !== null) return { allocation_id: line.allocation_id, via: "name" };
  }
  return null;
}

/** Payment-alert rules that send an app's alerts to one of this account's lines. */
export async function getCaptureRulesForAccount(userId: string, assetId: number): Promise<Row[]> {
  return (await query(
    `SELECT source_app, account_hint FROM capture_account_rules
     WHERE user_id = ? AND allocation_id IN (SELECT id FROM asset_allocations WHERE user_id = ? AND asset_id = ?)
     ORDER BY source_app, account_hint`,
    [userId, userId, assetId],
  )) as Row[];
}
