// Dev only: fake payment alerts for testing auto-capture end to end.
// Expectations are bank-based now (account checks match on the bank name, so
// e.g. any Maybank account satisfies "Maybank Savings"), so the test passes
// on real data as well as on the seed data (local/dev-seed.ts), not only on
// the seed's exact display names. Eight Android alerts: salary in, rent out,
// a purchase, a toll, a Grab ride (parsed, but with no matching account the
// recorder must ignore it), RM100 to Touch 'n Go for parents (two alerts,
// recorded as one transfer), and one promo that must be skipped. The wording
// is made up in the style of Malaysian bank alerts, not copied from real ones.
import type { TransactionCategory, TransactionType } from "@/interface/transaction";
import type { CapturedEvent } from "@/modules/transaction-capture";

/** Fake alerts carry this title prefix; debug builds let the app's own notifications with it through. */
export const DEV_TITLE_PREFIX = "[Dev] ";

export type CaptureSample = {
  /** Short name shown in the test report. */
  label: string;
  event: Omit<CapturedEvent, "id" | "postedAt">;
  /** What the parser should read, or null if the alert should be skipped. */
  expect: { type: "income" | "expense"; amount: number; merchant: string | null } | null;
  /** Parsed, but the recorder must not record it: Android alert with no matching account. */
  ignored?: boolean;
  /** How it should be recorded, where that differs from plain income/expense or needs checking. */
  recorded?: {
    type?: TransactionType;
    category?: TransactionCategory | null;
    /** The description it ends up with, where not the merchant (the in side of a transfer joins the out side). */
    description?: string;
    /** The account (line, as the pickers name it) it should land in: "From → To" for a transfer. */
    account?: string;
  };
};

/**
 * Bank-based account check: the expected name (from a sample, e.g.
 * "Maybank Savings") is satisfied by any recorded account of that bank, so
 * the test passes on real data, not only on the seed's exact names. Split the
 * expected and recorded names on " → " (a transfer is "From → To"); each
 * recorded part must contain the expected part's first word, case-insensitive
 * (e.g. "Maybank Premier Wealth · Main current" satisfies "Maybank Savings",
 * "CIMB Preferred · Current" satisfies "CIMB Current"). The "no account"
 * expectation stays exact.
 */
export function accountMatches(expected: string, actual: string): boolean {
  if (expected === "no account") return actual === "no account";
  const expectedParts = expected.split(" → ");
  const actualParts = actual.split(" → ");
  if (expectedParts.length !== actualParts.length) return false;
  return expectedParts.every((part, i) => {
    if (part === "no account") return actualParts[i] === "no account";
    const firstWord = part.trim().split(/\s+/)[0]?.toLowerCase();
    return !!firstWord && actualParts[i].toLowerCase().includes(firstWord);
  });
}

// One app per bank, like real bank apps, so an account learned for one fake bank doesn't catch the others.
const fakeApp = (bank: string) => ({
  app: `dev.fake.${bank.toLowerCase().replace(/[^a-z0-9]+/g, "")}`,
  appLabel: `${bank} (dev)`,
});

/**
 * A fake alert posted as a real notification reaches the listener as this
 * app's own: give it back the bank its title names ("[Dev] CIMB"), as the
 * queue mode does, so it is matched to an account like a real bank's alert.
 */
export function asFakeBankAlert<E extends { source: string; title?: string | null; app?: string | null; appLabel?: string | null }>(event: E): E {
  if (!__DEV__ || event.source !== "android_notification" || !event.title?.startsWith(DEV_TITLE_PREFIX)) return event;
  return { ...event, ...fakeApp(event.title.slice(DEV_TITLE_PREFIX.length).trim()) };
}

function android(bank: string, text: string): CaptureSample["event"] {
  return {
    source: "android_notification",
    ...fakeApp(bank),
    title: `${DEV_TITLE_PREFIX}${bank}`,
    text,
  };
}

function applePay(card: string, amount: string, merchant: string): CaptureSample["event"] {
  return {
    source: "ios_shortcut",
    app: "apple_pay",
    appLabel: `${DEV_TITLE_PREFIX}${card}`,
    title: merchant,
    text: "",
    amount,
    merchant,
  };
}

/**
 * Android bank / e-wallet alerts. `ref` makes each run's text unique, so a
 * second run isn't treated as the same alerts again.
 */
export function androidSamples(ref: string): CaptureSample[] {
  return [
    {
      label: "Salary RM3,000 into Maybank",
      event: android("Maybank", `Salary credit: You have received RM3,000 from EMPLOYER SDN BHD. Ref ${ref}`),
      expect: { type: "income", amount: 3000, merchant: "EMPLOYER SDN BHD" },
      recorded: { category: "salary", account: "Maybank Savings" },
    },
    {
      label: "House rent RM800 from CIMB",
      event: android("CIMB", `You have transferred RM800 to EN AHMAD (HOUSE RENT). Ref ${ref}`),
      expect: { type: "expense", amount: 800, merchant: "EN AHMAD" },
      recorded: { account: "CIMB Current" },
    },
    {
      label: "Groceries from Maybank",
      event: android("Maybank", `You have spent RM46 at TESCO SETIA ALAM with card ending 1155. Ref ${ref}`),
      expect: { type: "expense", amount: 46, merchant: "TESCO SETIA ALAM" },
      recorded: { category: "groceries", account: "Maybank Savings" },
    },
    {
      label: "RM100 for parents: Maybank side (out)",
      event: android("Maybank", `You have transferred RM100 to Touch 'n Go eWallet. Ref ${ref}`),
      expect: { type: "expense", amount: 100, merchant: "Touch 'n Go eWallet" },
      recorded: { type: "transfer", account: "Maybank Savings → Touch 'n Go eWallet" },
    },
    {
      label: "RM100 for parents: Touch 'n Go side (in)",
      event: android("Touch 'n Go", `Reload of RM100 received from MAYBANK. Ref ${ref}`),
      expect: { type: "income", amount: 100, merchant: "MAYBANK" },
      // Joins the Maybank side: one transfer, Maybank → Touch 'n Go.
      recorded: { type: "transfer", description: "Touch 'n Go eWallet", account: "Maybank Savings → Touch 'n Go eWallet" },
    },
    {
      label: "Toll from Touch 'n Go",
      event: android("Touch 'n Go", `Exit Toll: DASH - DENAI ALAM\nPayDirect Payment -RM3. Ref ${ref}`),
      expect: { type: "expense", amount: 3, merchant: "Exit Toll: DASH - DENAI ALAM" },
      recorded: { category: "transport", account: "Touch 'n Go eWallet" },
    },
    {
      // Parsed, but no account matches Grab: Android alerts with no matching
      // account are (by design, on device and server alike) ignored / not
      // recorded, so check() must pass when nothing matching was recorded.
      label: "Grab ride (no account)",
      event: android("Grab", `You paid RM15 to Grab for your ride to KLCC. Ref ${ref}`),
      expect: { type: "expense", amount: 15, merchant: "Grab" },
      ignored: true,
    },
    {
      label: "Promo (skip)",
      event: android("Grab", `Get RM5 off your next ride! Use code RIDE${ref}.`),
      expect: null,
    },
  ];
}

/** iOS: what the Apple Pay Transaction automation would hand the Log Card Payment shortcut. */
export function iosSamples(): CaptureSample[] {
  return [
    {
      label: "7-Eleven (Maybank Visa)",
      event: applePay("Maybank Visa", "RM18", "7-Eleven"),
      expect: { type: "expense", amount: 18, merchant: "7-Eleven" },
      recorded: { category: "groceries" },
    },
    {
      label: "AEON BIG (CIMB Mastercard)",
      event: applePay("CIMB Mastercard", "RM156", "AEON BIG"),
      expect: { type: "expense", amount: 156, merchant: "AEON BIG" },
      recorded: { category: "groceries" },
    },
    {
      label: "Petronas (Maybank Visa)",
      event: applePay("Maybank Visa", "MYR 80", "PETRONAS"),
      expect: { type: "expense", amount: 80, merchant: "PETRONAS" },
      recorded: { category: "transport" },
    },
    {
      label: "Empty amount (skip)",
      event: applePay("CIMB Mastercard", "", "Unknown"),
      expect: null,
    },
  ];
}
