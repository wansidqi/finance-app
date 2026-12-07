// Dev only: runs the fake alerts in local/dev-capture-samples.ts through
// auto-capture and checks what was recorded.
import { TransactionInterface } from "@/interface/transaction";
import { getLinkableAccounts } from "@/local/capture-account-service";
import { androidSamples, CaptureSample, iosSamples } from "@/local/dev-capture-samples";
import { getCapturesAfter, getLastCaptureId } from "@/local/pending-transaction-service";
import { getTransactionById } from "@/local/transaction-service";
import { debugEnqueue, hasNotificationAccess } from "@/modules/transaction-capture";
import * as Notifications from "expo-notifications";
import { ensureAndroidChannel, ensureNotificationPermissions } from "./notifications-core";
import { ingestCapturedEvents } from "./transaction-capture";

/**
 * - "notification" (Android): posts each sample as a real notification, so
 *   the system delivers it to the notification listener like a bank alert.
 * - "queue" (both): writes each sample straight into the native capture
 *   queue, as the listener (Android) or the Log Card Payment shortcut (iOS)
 *   would, skipping the OS step.
 */
export type CaptureTestMode = "notification" | "queue";

export type CaptureTestResult = { passed: number; total: number; lines: string[] };

const CHANNEL = "dev-capture-test";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runCaptureTest(mode: CaptureTestMode, platform: "android" | "ios"): Promise<CaptureTestResult> {
  const ref = String(Math.floor(100000 + Math.random() * 900000));
  const samples = platform === "android" ? androidSamples(ref) : iosSamples();
  const lastCapture = await getLastCaptureId();

  if (mode === "notification") {
    if (!hasNotificationAccess()) {
      throw new Error("Turn on notification access first (⚡ on Transactions), then run the test again.");
    }
    if (!(await ensureNotificationPermissions())) {
      throw new Error("Allow notifications for this app so the fake alerts can be posted.");
    }
    await ensureAndroidChannel({ id: CHANNEL, name: "Dev: fake bank alerts", color: "#2a9aa0" });
    for (const s of samples) {
      await Notifications.scheduleNotificationAsync({
        content: { title: s.event.title, body: s.event.text },
        trigger: { channelId: CHANNEL },
      });
      await sleep(250);
    }
    // Give the system time to hand them to the listener.
    await sleep(2500);
  } else {
    for (const s of samples) debugEnqueue({ ...s.event, postedAt: Date.now() });
  }

  await ingestCapturedEvents();

  // What this run recorded, as transactions.
  const recorded: TransactionInterface[] = [];
  for (const c of await getCapturesAfter(lastCapture)) {
    const t = c.transaction_id != null ? await getTransactionById(c.transaction_id) : null;
    if (t) recorded.push(t);
  }
  const accountNames = new Map((await getLinkableAccounts()).map((a) => [a.allocation_id, a.display_name]));

  const lines: string[] = [];
  let passed = 0;
  const unclaimed = [...recorded];
  for (const s of samples) {
    const { ok, note } = check(s, unclaimed, accountNames);
    if (ok) passed++;
    lines.push(`${ok ? "✓" : "✗"} ${s.label}${note ? ` (${note})` : ""}`);
  }
  if (unclaimed.length) lines.push(`✗ ${unclaimed.length} unexpected transaction(s) recorded`);
  if (mode === "notification") {
    lines.push("", "Real alerts all come from this app, so they share one learned account.");
  }
  return { passed, total: samples.length, lines };
}

/** Expected ones must be recorded with the right fields; skipped ones must not be. */
function check(
  sample: CaptureSample,
  unclaimed: TransactionInterface[],
  accountNames: Map<number, string>,
): { ok: boolean; note?: string } {
  const { expect, recorded } = sample;
  if (expect === null) {
    const marker = sample.event.text || sample.event.merchant || "";
    const leaked = unclaimed.some((t) => !!marker && !!t.description && marker.includes(t.description));
    return { ok: !leaked, note: leaked ? "was recorded" : undefined };
  }
  const i = unclaimed.findIndex(
    (t) => Math.abs(t.amount - expect.amount) < 0.005 && (t.description ?? null) === (expect.merchant ?? t.description),
  );
  if (i < 0) return { ok: false, note: "not recorded" };
  const [t] = unclaimed.splice(i, 1);

  const problems: string[] = [];
  const wantType = recorded?.type ?? expect.type;
  if (t.type !== wantType) problems.push(`type ${t.type}, want ${wantType}`);
  if (recorded?.category !== undefined && t.category !== recorded.category) {
    problems.push(`category ${t.category ?? "none"}, want ${recorded.category ?? "none"}`);
  }
  if (recorded?.attention !== undefined && t.attention !== recorded.attention) {
    problems.push(`flag ${t.attention ?? "none"}, want ${recorded.attention ?? "none"}`);
  }
  if (problems.length) return { ok: false, note: problems.join("; ") };

  const account = t.allocation_id != null ? accountNames.get(t.allocation_id) : null;
  return { ok: true, note: account ? `→ ${account}` : "no account yet" };
}
