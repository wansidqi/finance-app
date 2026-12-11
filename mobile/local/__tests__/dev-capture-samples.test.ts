/** The dev test samples must parse to what they claim, or the in-app test report would mislead. */
import { parseCapturedEvent } from "../capture-parser";
import { accountMatches, androidSamples, asFakeBankAlert, iosSamples } from "../dev-capture-samples";

const samples = [...androidSamples("483920"), ...iosSamples()];

test.each(samples.map((s) => [s.label, s] as const))("%s", (_, sample) => {
  const parsed = parseCapturedEvent({ ...sample.event, id: "t", postedAt: Date.UTC(2026, 11, 7) });
  if (sample.expect === null) {
    expect(parsed).toBeNull();
  } else {
    expect(parsed).toMatchObject(sample.expect);
  }
});

test("the Grab ride is parsed but marked ignored, with its parsed expect intact", () => {
  const grab = androidSamples("483920").find((s) => s.label === "Grab ride (no account)")!;
  expect(grab.ignored).toBe(true);
  expect(grab.expect).toEqual({ type: "expense", amount: 15, merchant: "Grab" });
  expect(grab.recorded?.account).toBeUndefined();
  // The parser still reads it (covered by the test.each above): kept in
  // `expect` so other tests asserting parser output keep working.
  const parsed = parseCapturedEvent({ ...grab.event, id: "t", postedAt: Date.UTC(2026, 11, 7) });
  expect(parsed).toMatchObject(grab.expect!);
});

test("only the Grab sample is ignored; the others are unchanged", () => {
  const all = [...androidSamples("483920"), ...iosSamples()];
  expect(all.filter((s) => s.ignored).map((s) => s.label)).toEqual(["Grab ride (no account)"]);
  expect(androidSamples("483920")).toHaveLength(8);
  expect(iosSamples()).toHaveLength(4);
});

test("account matching is bank-based, so real account names satisfy the samples", () => {
  // Seed names still match exactly.
  expect(accountMatches("Maybank Savings", "Maybank Savings")).toBe(true);
  expect(accountMatches("CIMB Current", "CIMB Current")).toBe(true);
  // Real-data names from the user's phone.
  expect(accountMatches("Maybank Savings", "Maybank Premier Wealth · Main current")).toBe(true);
  expect(accountMatches("CIMB Current", "CIMB Preferred · Current")).toBe(true);
  expect(accountMatches("Touch 'n Go eWallet", "Touch 'n Go eWallet")).toBe(true);
  // Transfers: each side of " → " matched by bank.
  expect(accountMatches("Maybank Savings → Touch 'n Go eWallet", "Maybank Premier Wealth · Main current → Touch 'n Go eWallet")).toBe(true);
  expect(accountMatches("Maybank Savings → Touch 'n Go eWallet", "Maybank Premier Wealth → CIMB Preferred")).toBe(false);
  expect(accountMatches("Maybank Savings", "Maybank Premier Wealth → Touch 'n Go eWallet")).toBe(false);
  // Different bank, and case-insensitivity.
  expect(accountMatches("Maybank Savings", "CIMB Preferred · Current")).toBe(false);
  expect(accountMatches("maybank savings", "MAYBANK Premier Wealth")).toBe(true);
  // "no account" stays exact.
  expect(accountMatches("no account", "no account")).toBe(true);
  expect(accountMatches("no account", "Maybank Premier Wealth")).toBe(false);
  expect(accountMatches("Maybank Savings", "no account")).toBe(false);
});

test("a fake alert posted as a real notification gets its bank back from the title", () => {
  const posted = { source: "android_notification", app: "com.lumvyr.zakattracker.dev", appLabel: "Zakat Tracker", title: "[Dev] Touch 'n Go", text: "x" };
  expect(asFakeBankAlert(posted)).toMatchObject({ app: "dev.fake.touchngo", appLabel: "Touch 'n Go (dev)" });
  const real = { ...posted, app: "com.cimb.octo", appLabel: "CIMB OCTO", title: "CIMB" };
  expect(asFakeBankAlert(real)).toBe(real);
});
