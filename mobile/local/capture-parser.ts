// Dev/test-only (retirement phase 2b chunk 3): production capture is
// server-side — raw alerts are POSTed to /api/capture/events and the server
// parses them. This parser now only backs the dev samples and their tests
// (local/dev-capture-samples.ts, __tests__/capture-parser.test.ts,
// __tests__/dev-capture-samples.test.ts), which assert what a sample alert
// should read as. Do not use it in the ingest path.
import type { CapturedEvent } from "@/modules/transaction-capture";

/** A captured payment read from its alert, before it is recorded. */
export type ParsedCapture = {
  /** Direction only; the recorder refines it (loan → debt_payment, etc.). */
  type: "income" | "expense";
  amount: number;
  merchant: string | null;
  occurred_at: string;
  /** Where it came from: the bank / wallet app name, or the card. */
  source_label: string;
  /** The alerting app: Android package, or "apple_pay". */
  source_app: string | null;
  /**
   * Which of the user's accounts or cards the alert names, if any: the last 4
   * digits ("card ending 1155" → "1155"), or the Apple Pay card name.
   */
  account_hint: string | null;
  /** The alert text as captured, kept so the user can see what it was read from. */
  raw_text: string;
  /** Same payment captured twice (re-posted alert, shortcut ran twice) gives the same value. */
  fingerprint: string;
};

// Codes and verification prompts often quote an amount too ("TAC for RM50 transfer").
const SECURITY = /\b(TAC|OTP|one[- ]time (?:password|pin)|verification code|kod pengesahan|secure ?2u|approve (?:this|the) (?:transaction|payment))\b/i;
// Offers, not payments: "Get RM5 off", "up to RM100 cashback", "Win RM1,000".
const PROMO =
  /(\bup to (?:RM|MYR)|\bsave (?:RM|MYR)|\d\s?% ?off|\b(?:RM|MYR)\s?[\d,.]+ off\b|\bpromo|\bvoucher|\bwin\b|\bmenang|\bdiskaun|\bdiscount|\bclaim (?:now|your)|\bpercuma|\bfree\b|\bdeal\b|\boffers?\b|\btawaran)/i;
// Did not go through, or only asked for.
const NOT_DONE = /\b(failed|unsuccessful|declined|rejected|gagal|ditolak|cancell?ed|dibatalkan|request(?:ed|s)?|minta|pending approval)\b/i;

const INCOMING =
  /\b(received|receive|credited|deposit(?:ed)?|refund(?:ed)?|cashback|money in|incoming|transfer(?:red)? from|sent you|you got|diterima|terima|masuk|dikreditkan|pemulangan|bayaran balik)\b/i;
const OUTGOING =
  /\b(paid|payment|pay|spent|spend|debited|debit|deducted|deduction|purchase[ds]?|charged|withdrawn|withdrawal|transfer(?:red)? to|transferred|transfer of|transfer|duitnow|sent to|you sent|transaction of|bayaran|pembayaran|dibayar|dicaj|pengeluaran|pindahan|pemindahan|belian|card ending|kad berakhir)\b/i;

const AMOUNT = /(?:RM|MYR)\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/gi;
// An amount right after one of these is a balance or limit, not the payment.
const NOT_PAYMENT_AMOUNT = /(bal(?:ance)?|baki|limit|had|available|tersedia)\W{0,3}(?:is|:|ialah|adalah)?\s*$/i;

const MERCHANT =
  /\b(?:at|to|from|kepada|daripada|dari|di)\s+([A-Za-z0-9][A-Za-z0-9&'@*.\-/ ]{1,40}?)(?=\s+(?:at|to|from|kepada|daripada|dari|on|via|using|for|with|pada|ref|reference|untuk|melalui|has|have|is|was|successful|success|berjaya|telah)\b|[.,;:!\n(]|\s+\d{1,2}[/-]\d|\s*$)/gi;
// "card ending 1155", "a/c no. 1234567890", "akaun berakhir 4321", "kad ***1155".
const ACCOUNT_DIGITS = /\b(?:card|kad|a\/c|acc(?:ount)?|akaun)\b[^\d\n]{0,25}?(\d{4,})\b/i;
// "xxxx1155", "***4321", "•• 1155" with no "card"/"account" word before it.
const MASKED_DIGITS = /[x*•]{2,}[\s-]?(\d{4})\b/i;

// Touch 'n Go PayDirect tolls name the plaza on their own line, with no "at" or "to": "Exit Toll: DASH - DENAI ALAM".
const TOLL = /^\s*((?:exit|entry)\s+toll\s*:\s*.+?)\s*(?:-?\s*(?:RM|MYR)\s?[\d,.]+)?\s*$/im;
// "Tap here to check the transaction details" is an instruction, not who was paid.
const NOT_MERCHANT = /^(your|you|account|acc|a\/c|card|kad|akaun|anda|the|bank|wallet|rm|myr|check|view|see|open|tap|\d+$)/i;
// Money in that opens with who sent it: "ALI BIN ABU has transferred RM 1.00 to you".
const SENDER = /^\s*([A-Za-z][A-Za-z0-9&'@.\-/ ]{1,60}?)\s+(?:has|have)\s+(?:transferred|sent|paid)\b/im;

/**
 * Apps that never send the user's own payment alerts: Google's (Gmail, Messages,
 * Chat...), other mail clients, chat apps. A mail or message that merely mentions
 * "RM50" isn't a payment. Mirrors IGNORED_PREFIXES in PaymentNotificationListener.kt;
 * this copy also covers alerts already in the queue.
 */
const IGNORED_APPS =
  /^(com\.google\.|com\.android\.(mms|email)|com\.samsung\.android\.(email|messaging)|com\.microsoft\.office\.outlook|com\.yahoo\.mobile\.client\.android\.mail|ch\.protonmail|com\.whatsapp|org\.telegram|com\.facebook\.(orca|katana)|com\.instagram|com\.twitter|com\.linkedin|com\.slack|com\.discord)/i;

export const isIgnoredApp = (app: string | null | undefined): boolean => !!app && IGNORED_APPS.test(app);

/** "RM1,234.50", "MYR 12.5", "12.50" → number; null if there's no positive amount. */
export function parseAmountText(text: string | undefined | null): number | null {
  if (!text) return null;
  const match = text.replace(/\s/g, "").match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function findPaymentAmount(body: string): number | null {
  for (const m of body.matchAll(AMOUNT)) {
    const before = body.slice(Math.max(0, (m.index ?? 0) - 24), m.index);
    if (NOT_PAYMENT_AMOUNT.test(before)) continue;
    const n = parseAmountText(m[1]);
    if (n != null) return n;
  }
  return null;
}

function findMerchant(body: string): string | null {
  for (const m of body.matchAll(MERCHANT)) {
    const name = m[1].trim().replace(/\s{2,}/g, " ");
    if (name.length < 2 || NOT_MERCHANT.test(name)) continue;
    return name;
  }
  return null;
}

function sender(text: string): string | null {
  const name = text.match(SENDER)?.[1].trim().replace(/\s{2,}/g, " ");
  return name && !NOT_MERCHANT.test(name) ? name : null;
}

/** Last 4 digits of the card or account the alert names; null if none. */
export function findAccountHint(body: string): string | null {
  const m = body.match(ACCOUNT_DIGITS) ?? body.match(MASKED_DIGITS);
  return m ? m[1].slice(-4) : null;
}

function direction(body: string): "income" | "expense" | null {
  // "Payment received from …" mentions both; money coming in wins.
  if (INCOMING.test(body)) return "income";
  if (OUTGOING.test(body)) return "expense";
  return null;
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Reads one captured payment. Returns null for anything that isn't a
 * completed payment in or out: promos, TAC/OTP prompts, failed or requested
 * payments, balance updates. Nothing is saved from here; the result goes to
 * the review list, so a wrong guess costs the user one tap, not a wrong ledger.
 */
export function parseCapturedEvent(event: CapturedEvent): ParsedCapture | null {
  const postedAt = Number.isFinite(event.postedAt) && event.postedAt > 0 ? event.postedAt : Date.now();
  const minute = Math.floor(postedAt / 60000);
  const occurred_at = new Date(postedAt).toISOString();

  if (event.source === "ios_shortcut") {
    const amount = parseAmountText(event.amount);
    if (amount == null) return null;
    const merchant = event.merchant?.trim() || null;
    const card = event.appLabel?.trim() || null;
    return {
      type: "expense",
      amount,
      merchant,
      occurred_at,
      source_label: card || "Apple Pay",
      source_app: event.app || "apple_pay",
      account_hint: card && !/^apple pay$/i.test(card) ? card.toLowerCase() : null,
      raw_text: [merchant, event.amount].filter(Boolean).join(" · "),
      fingerprint: `ios|${amount.toFixed(2)}|${normalize(merchant ?? "")}|${minute}`,
    };
  }

  if (isIgnoredApp(event.app)) return null;

  const body = [event.title, event.text].filter(Boolean).join("\n").trim();
  if (!body) return null;
  if (SECURITY.test(body) || PROMO.test(body) || NOT_DONE.test(body)) return null;

  const type = direction(body);
  if (!type) return null;
  const amount = findPaymentAmount(body);
  if (amount == null) return null;

  return {
    type,
    amount,
    merchant:
      body.match(TOLL)?.[1].replace(/\s{2,}/g, " ") ??
      (type === "income" ? sender(event.text || body) : null) ??
      findMerchant(event.text || body) ??
      findMerchant(body),
    occurred_at,
    source_label: event.appLabel?.trim() || event.app || "Notification",
    source_app: event.app || null,
    account_hint: findAccountHint(body),
    raw_text: body,
    fingerprint: `android|${event.app ?? ""}|${amount.toFixed(2)}|${normalize(body)}|${minute}`,
  };
}
