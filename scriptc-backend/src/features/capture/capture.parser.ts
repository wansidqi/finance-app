// Ported from mobile/local/capture-parser.ts. Pure: an alert in, a parsed payment (or null) out.
// Nothing is saved from here; the recorder decides what to do with the result.

/** One captured alert, as the phone sends it. */
export interface CapturedEvent {
  source: string; // "android_notification" | "ios_shortcut"
  app: string | null;
  appLabel: string | null;
  title: string;
  text: string;
  amount: string | null; // iOS only
  merchant: string | null; // iOS only
  postedAt: number; // epoch ms
}

export interface ParsedCapture {
  /** Direction only; the recorder refines it. */
  type: string; // "income" | "expense"
  amount: number;
  merchant: string | null;
  occurred_at: string;
  source_label: string;
  source_app: string | null;
  /** The last 4 digits of the card/account the alert names, or the Apple Pay card name. */
  account_hint: string | null;
  raw_text: string;
  /** Same payment captured twice (re-posted alert, shortcut run twice) gives the same value. */
  fingerprint: string;
}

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

// Touch 'n Go PayDirect tolls name the plaza on their own line: "Exit Toll: DASH - DENAI ALAM".
const TOLL = /^\s*((?:exit|entry)\s+toll\s*:\s*.+?)\s*(?:-?\s*(?:RM|MYR)\s?[\d,.]+)?\s*$/im;
// "Tap here to check the transaction details" is an instruction, not who was paid.
const NOT_MERCHANT = /^(your|you|account|acc|a\/c|card|kad|akaun|anda|the|bank|wallet|rm|myr|check|view|see|open|tap|\d+$)/i;
// Money in that opens with who sent it: "ALI BIN ABU has transferred RM 1.00 to you".
const SENDER = /^\s*([A-Za-z][A-Za-z0-9&'@.\-/ ]{1,60}?)\s+(?:has|have)\s+(?:transferred|sent|paid)\b/im;

/**
 * Apps that never send the user's own payment alerts: Google's (Gmail, Messages, Chat...), other
 * mail clients and chat apps. A mail or message that merely mentions "RM50" isn't a payment.
 */
const IGNORED_APPS =
  /^(com\.google\.|com\.android\.(mms|email)|com\.samsung\.android\.(email|messaging)|com\.microsoft\.office\.outlook|com\.yahoo\.mobile\.client\.android\.mail|ch\.protonmail|com\.whatsapp|org\.telegram|com\.facebook\.(orca|katana)|com\.instagram|com\.twitter|com\.linkedin|com\.slack|com\.discord)/i;

export function isIgnoredApp(app: string | null): boolean {
  return app !== null && app !== "" && IGNORED_APPS.test(app);
}

/** "RM1,234.50", "MYR 12.5", "12.50" -> number; -1 when there is no positive amount. */
export function parseAmountText(text: string | null): number {
  if (text === null || text === "") return -1;
  const match = text.replace(/\s/g, "").match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/);
  if (match === null) return -1;
  const n = Number(match[0].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : -1;
}

function findPaymentAmount(body: string): number {
  for (const m of body.matchAll(AMOUNT)) {
    const at = m.index === undefined ? 0 : m.index;
    const before = body.slice(Math.max(0, at - 24), at);
    if (NOT_PAYMENT_AMOUNT.test(before)) continue;
    const n = parseAmountText(m[1]);
    if (n > 0) return n;
  }
  return -1;
}

function squeeze(s: string): string {
  return s.trim().replace(/\s{2,}/g, " ");
}

function findMerchant(body: string): string | null {
  for (const m of body.matchAll(MERCHANT)) {
    const name = squeeze(m[1]);
    if (name.length < 2 || NOT_MERCHANT.test(name)) continue;
    return name;
  }
  return null;
}

function sender(text: string): string | null {
  const m = text.match(SENDER);
  if (m === null) return null;
  const name = squeeze(m[1]);
  return name !== "" && !NOT_MERCHANT.test(name) ? name : null;
}

/** Last 4 digits of the card or account the alert names; null if none. */
export function findAccountHint(body: string): string | null {
  const m = body.match(ACCOUNT_DIGITS);
  if (m !== null) return m[1].slice(-4);
  const masked = body.match(MASKED_DIGITS);
  return masked !== null ? masked[1].slice(-4) : null;
}

function direction(body: string): string {
  // "Payment received from ..." mentions both; money coming in wins.
  if (INCOMING.test(body)) return "income";
  if (OUTGOING.test(body)) return "expense";
  return "";
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

function firstNonEmpty(a: string | null, b: string): string {
  return a !== null && a.trim() !== "" ? a.trim() : b;
}

/**
 * Reads one captured payment. Null for anything that isn't a completed payment in or out: promos,
 * TAC/OTP prompts, failed or requested payments, balance updates.
 */
export function parseCapturedEvent(event: CapturedEvent, nowMs: number): ParsedCapture | null {
  const postedAt = Number.isFinite(event.postedAt) && event.postedAt > 0 ? event.postedAt : nowMs;
  const minute = Math.floor(postedAt / 60000);
  const occurredAt = new Date(postedAt).toISOString();

  if (event.source === "ios_shortcut") {
    const amount = parseAmountText(event.amount);
    if (amount < 0) return null;
    const merchantText = event.merchant === null ? "" : event.merchant.trim();
    const merchant = merchantText === "" ? null : merchantText;
    const cardText = event.appLabel === null ? "" : event.appLabel.trim();
    const parts: string[] = [];
    if (merchant !== null) parts.push(merchant);
    if (event.amount !== null && event.amount !== "") parts.push(event.amount);
    return {
      type: "expense",
      amount,
      merchant,
      occurred_at: occurredAt,
      source_label: cardText !== "" ? cardText : "Apple Pay",
      source_app: event.app !== null && event.app !== "" ? event.app : "apple_pay",
      account_hint: cardText !== "" && !/^apple pay$/i.test(cardText) ? cardText.toLowerCase() : null,
      raw_text: parts.join(" · "),
      fingerprint: "ios|" + amount.toFixed(2) + "|" + normalize(merchant === null ? "" : merchant) + "|" + minute,
    };
  }

  if (isIgnoredApp(event.app)) return null;

  const body = [event.title, event.text].filter((x) => x !== "").join("\n").trim();
  if (body === "") return null;
  if (SECURITY.test(body) || PROMO.test(body) || NOT_DONE.test(body)) return null;

  const type = direction(body);
  if (type === "") return null;
  const amount = findPaymentAmount(body);
  if (amount < 0) return null;

  const text = event.text !== "" ? event.text : body;
  const toll = body.match(TOLL);
  let merchant: string | null = toll !== null ? squeeze(toll[1]) : null;
  if (merchant === null && type === "income") merchant = sender(text);
  if (merchant === null) merchant = findMerchant(text);
  if (merchant === null) merchant = findMerchant(body);

  const app = event.app !== null && event.app !== "" ? event.app : null;
  return {
    type,
    amount,
    merchant,
    occurred_at: occurredAt,
    source_label: firstNonEmpty(event.appLabel, app !== null ? app : "Notification"),
    source_app: app,
    account_hint: findAccountHint(body),
    raw_text: body,
    fingerprint: "android|" + (app === null ? "" : app) + "|" + amount.toFixed(2) + "|" + normalize(body) + "|" + minute,
  };
}
