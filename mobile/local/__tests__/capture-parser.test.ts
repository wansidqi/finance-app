/**
 * The alert texts below are written in the style of Malaysian bank and
 * e-wallet notifications, not copied from real ones — real wording varies
 * by app and version, which is why everything parsed lands in a review list
 * rather than straight in the ledger.
 */
import type { CapturedEvent } from "@/modules/transaction-capture";
import { parseAmountText, parseCapturedEvent } from "../capture-parser";

const POSTED = Date.UTC(2026, 11, 7, 4, 30);

function alert(title: string, text: string, app = "com.example.bank", appLabel = "Bank"): CapturedEvent {
  return { id: "x", source: "android_notification", app, appLabel, title, text, postedAt: POSTED };
}

describe("parseAmountText", () => {
  test.each([
    ["RM12.50", 12.5],
    ["MYR 1,234.56", 1234.56],
    ["RM 5", 5],
    ["12.5", 12.5],
    ["RM 1 234.00", 1234],
  ])("%s → %d", (text, expected) => {
    expect(parseAmountText(text)).toBe(expected);
  });

  test("no positive amount gives null", () => {
    expect(parseAmountText("")).toBeNull();
    expect(parseAmountText("RM0.00")).toBeNull();
    expect(parseAmountText(undefined)).toBeNull();
  });
});

describe("parseCapturedEvent: Android alerts", () => {
  test("card purchase is an expense with merchant", () => {
    const r = parseCapturedEvent(alert("Card transaction", "You have spent RM45.90 at TESCO SETIA ALAM on 07/12 with card ending 1234."));
    expect(r).toMatchObject({ type: "expense", amount: 45.9, merchant: "TESCO SETIA ALAM", source_label: "Bank" });
    expect(r?.occurred_at).toBe(new Date(POSTED).toISOString());
  });

  test("e-wallet payment", () => {
    const r = parseCapturedEvent(alert("Payment successful", "You paid RM8.00 to Kopi Kenangan.", "wallet", "TNG eWallet"));
    expect(r).toMatchObject({ type: "expense", amount: 8, merchant: "Kopi Kenangan" });
  });

  test("Touch 'n Go toll is named by its plaza", () => {
    for (const [title, text] of [
      ["Exit Toll: DASH - DENAI ALAM", "PayDirect Payment -RM2.30"],
      ["Exit Toll: DASH - DENAI ALAM -RM2.30", "PayDirect Payment"],
      ["Touch 'n Go eWallet", "Exit Toll: DASH - DENAI ALAM\nPayDirect Payment\n-RM2.30"],
      ["PayDirect", "RM2.30 deducted.\nEntry Toll: KESAS - SUNWAY"],
    ]) {
      const r = parseCapturedEvent(alert(title, text, "my.com.tngdigital.ewallet", "TNG eWallet"));
      expect(r).toMatchObject({ type: "expense", amount: 2.3 });
      expect(r?.merchant).toMatch(/^(Exit Toll: DASH - DENAI ALAM|Entry Toll: KESAS - SUNWAY)$/);
    }
  });

  test("Maybank2u DuitNow is money out, to the person named", () => {
    const r = parseCapturedEvent(alert("Maybank2u: Transfer", "DuitNow of RM 1.00 to ALI BIN ABU. Mobile No: 0123456789."));
    expect(r).toMatchObject({ type: "expense", amount: 1, merchant: "ALI BIN ABU" });
  });

  test("Maybank2u Scan & Pay success is money out, to the merchant named", () => {
    const r = parseCapturedEvent(
      alert("Maybank2u: Scan & Pay", "Successful payment of RM 5.00 to MOSKA ENTERPRISE. REF: 378554123456"),
    );
    expect(r).toMatchObject({ type: "expense", amount: 5, merchant: "MOSKA ENTERPRISE" });
  });

  test("Touch 'n Go money received is named by its sender, not 'check the transaction details'", () => {
    const r = parseCapturedEvent(
      alert("You've received money!", "ALI BIN ABU has transferred RM 1.00 to you. Tap here to check the transaction details."),
    );
    expect(r).toMatchObject({ type: "income", amount: 1, merchant: "ALI BIN ABU" });
  });

  test("money received is income", () => {
    const r = parseCapturedEvent(alert("DuitNow", "You have received RM1,500.00 from AHMAD BIN ALI."));
    expect(r).toMatchObject({ type: "income", amount: 1500, merchant: "AHMAD BIN ALI" });
  });

  test("'payment received' counts as money in", () => {
    expect(parseCapturedEvent(alert("", "Payment of RM20.00 received from SITI."))?.type).toBe("income");
  });

  test("Malay wording", () => {
    expect(parseCapturedEvent(alert("", "Pembayaran RM15.00 kepada GRAB berjaya."))).toMatchObject({
      type: "expense",
      amount: 15,
      merchant: "GRAB",
    });
    expect(parseCapturedEvent(alert("", "Wang masuk RM200.00 daripada ALI."))?.type).toBe("income");
  });

  test("skips the balance and takes the payment amount", () => {
    const r = parseCapturedEvent(alert("", "Balance: RM1,000.00. You paid RM30.00 to SHELL."));
    expect(r?.amount).toBe(30);
  });

  test("does not take 'your account' as the merchant", () => {
    const r = parseCapturedEvent(alert("", "RM500.00 has been credited to your account from EMPLOYER SDN BHD."));
    expect(r).toMatchObject({ type: "income", amount: 500, merchant: "EMPLOYER SDN BHD" });
  });

  test.each([
    ["promo", "Get RM5 off your next ride! Use code RIDE5."],
    ["up to", "Earn up to RM100 cashback this weekend"],
    ["TAC", "Your TAC for transfer of RM250.00 to ALI is 123456."],
    ["failed", "Payment of RM30.00 to SHELL failed."],
    ["request", "ALI requested RM20.00 from you."],
    ["balance only", "Your balance is RM120.00"],
    ["no amount", "You paid for your order"],
  ])("ignores %s", (_, text) => {
    expect(parseCapturedEvent(alert("", text))).toBeNull();
  });

  test("same alert gives the same fingerprint; another amount differs", () => {
    const a = parseCapturedEvent(alert("", "You paid RM8.00 to Kopi."));
    const b = parseCapturedEvent(alert("", "You  paid RM8.00 to Kopi."));
    const c = parseCapturedEvent(alert("", "You paid RM9.00 to Kopi."));
    expect(a?.fingerprint).toBe(b?.fingerprint);
    expect(a?.fingerprint).not.toBe(c?.fingerprint);
  });
});

describe("parseCapturedEvent: iOS shortcut", () => {
  const base: CapturedEvent = {
    id: "y",
    source: "ios_shortcut",
    app: "apple_pay",
    appLabel: "Maybank Visa",
    title: "",
    text: "",
    amount: "RM12.50",
    merchant: "7-Eleven",
    postedAt: POSTED,
  };

  test("Apple Pay payment is an expense", () => {
    expect(parseCapturedEvent(base)).toMatchObject({
      type: "expense",
      amount: 12.5,
      merchant: "7-Eleven",
      source_label: "Maybank Visa",
    });
  });

  test("missing merchant and card fall back", () => {
    expect(parseCapturedEvent({ ...base, merchant: "", appLabel: null })).toMatchObject({
      merchant: null,
      source_label: "Apple Pay",
    });
  });

  test("unreadable amount is skipped", () => {
    expect(parseCapturedEvent({ ...base, amount: "" })).toBeNull();
  });
});
