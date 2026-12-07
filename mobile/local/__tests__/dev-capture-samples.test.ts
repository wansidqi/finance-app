/** The dev test samples must parse to what they claim, or the in-app test report would mislead. */
import { parseCapturedEvent } from "../capture-parser";
import { androidSamples, iosSamples } from "../dev-capture-samples";

const samples = [...androidSamples("483920"), ...iosSamples()];

test.each(samples.map((s) => [s.label, s] as const))("%s", (_, sample) => {
  const parsed = parseCapturedEvent({ ...sample.event, id: "t", postedAt: Date.UTC(2026, 11, 7) });
  if (sample.expect === null) {
    expect(parsed).toBeNull();
  } else {
    expect(parsed).toMatchObject(sample.expect);
  }
});
