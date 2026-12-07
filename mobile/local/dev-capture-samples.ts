// Dev only: fake payment alerts for testing auto-capture end to end, built
// around the seed data (local/dev-seed.ts): its Maybank / CIMB / Touch 'n Go
// accounts and its car loan. Seven alerts: six recorded (two are a transfer
// pair) and one promo that must be skipped. The wording is
// made up in the style of Malaysian bank alerts, not copied from real ones.
import type { SpendingCategory, TransactionAttention, TransactionType } from "@/interface/transaction";
import type { CapturedEvent } from "@/modules/transaction-capture";

/** Fake alerts carry this title prefix; debug builds let the app's own notifications with it through. */
export const DEV_TITLE_PREFIX = "[Dev] ";

export type CaptureSample = {
  /** Short name shown in the test report. */
  label: string;
  event: Omit<CapturedEvent, "id" | "postedAt">;
  /** What the parser should read, or null if the alert should be skipped. */
  expect: { type: "income" | "expense"; amount: number; merchant: string | null } | null;
  /** How it should be recorded, where that differs from plain income/expense or needs checking. */
  recorded?: { type?: TransactionType; category?: SpendingCategory | null; attention?: TransactionAttention | null };
};

function android(bank: string, text: string): CaptureSample["event"] {
  return {
    source: "android_notification",
    app: "dev.fake.bank",
    appLabel: `${bank} (dev)`,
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
      label: "Maybank card spend",
      event: android("Maybank", `You have spent RM45.90 at TESCO SETIA ALAM with card ending 1155. Ref ${ref}`),
      expect: { type: "expense", amount: 45.9, merchant: "TESCO SETIA ALAM" },
      recorded: { category: "groceries" },
    },
    {
      label: "CIMB salary in",
      event: android("CIMB", `DuitNow: You have received RM5,200.00 from EMPLOYER SDN BHD. Ref ${ref}`),
      expect: { type: "income", amount: 5200, merchant: "EMPLOYER SDN BHD" },
    },
    {
      label: "TNG eWallet payment",
      event: android("Touch 'n Go", `You paid RM12.50 to Kopi Kenangan. Ref ${ref}`),
      expect: { type: "expense", amount: 12.5, merchant: "Kopi Kenangan" },
      recorded: { category: "food" },
    },
    {
      label: "Car loan (Myvi)",
      event: android("Maybank", `Payment of RM780.00 to PERODUA MYVI LOAN successful. Ref ${ref}`),
      expect: { type: "expense", amount: 780, merchant: "PERODUA MYVI LOAN" },
      recorded: { type: "expense", category: "debt" },
    },
    {
      label: "Top up TNG from Maybank (transfer out)",
      event: android("Maybank", `You have transferred RM100.00 to Touch 'n Go eWallet. Ref ${ref}`),
      expect: { type: "expense", amount: 100, merchant: "Touch 'n Go eWallet" },
      recorded: { attention: "possible_transfer" },
    },
    {
      label: "TNG reload received (transfer in)",
      event: android("Touch 'n Go", `Reload of RM100.00 received from MAYBANK. Ref ${ref}`),
      expect: { type: "income", amount: 100, merchant: "MAYBANK" },
      recorded: { attention: "possible_transfer" },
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
      event: applePay("Maybank Visa", "RM18.40", "7-Eleven"),
      expect: { type: "expense", amount: 18.4, merchant: "7-Eleven" },
      recorded: { category: "groceries" },
    },
    {
      label: "AEON BIG (CIMB Mastercard)",
      event: applePay("CIMB Mastercard", "RM156.30", "AEON BIG"),
      expect: { type: "expense", amount: 156.3, merchant: "AEON BIG" },
      recorded: { category: "groceries" },
    },
    {
      label: "Petronas (Maybank Visa)",
      event: applePay("Maybank Visa", "MYR 80.00", "PETRONAS"),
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
