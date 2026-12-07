/** The dev test samples must parse to what they claim, or the in-app test report would mislead. */
import { parseCapturedEvent } from "../capture-parser";
import { androidSamples, asFakeBankAlert, iosSamples } from "../dev-capture-samples";

const samples = [...androidSamples("483920"), ...iosSamples()];

test.each(samples.map((s) => [s.label, s] as const))("%s", (_, sample) => {
  const parsed = parseCapturedEvent({ ...sample.event, id: "t", postedAt: Date.UTC(2026, 11, 7) });
  if (sample.expect === null) {
    expect(parsed).toBeNull();
  } else {
    expect(parsed).toMatchObject(sample.expect);
  }
});

test("a fake alert posted as a real notification gets its bank back from the title", () => {
  const posted = { source: "android_notification", app: "com.lumvyr.zakattracker.dev", appLabel: "Zakat Tracker", title: "[Dev] Touch 'n Go", text: "x" };
  expect(asFakeBankAlert(posted)).toMatchObject({ app: "dev.fake.touchngo", appLabel: "Touch 'n Go (dev)" });
  const real = { ...posted, app: "com.cimb.octo", appLabel: "CIMB OCTO", title: "CIMB" };
  expect(asFakeBankAlert(real)).toBe(real);
});
