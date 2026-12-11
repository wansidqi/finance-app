// Dev only: runs the fake alerts in local/dev-capture-samples.ts through
// auto-capture and checks what was recorded.
import { TransactionInterface } from "@/interface/transaction";
import { getAllAllocations } from "@/local/asset-service";
import { getLinkableAccounts } from "@/local/capture-account-service";
import { accountMatches, androidSamples, CaptureSample, iosSamples } from "@/local/dev-capture-samples";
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
  // Before anything is posted: the live sync may record them as soon as they land.
  const before = await lineBalances();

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

  // What the run did to each balance, so a payment that didn't move one shows up here.
  lines.push("", "Balances:");
  for (const [name, after] of await lineBalances()) {
    const was = before.get(name);
    lines.push(`${name}: ${was == null ? "new" : money(was)} → ${money(after)}`);
  }
  return { passed, total: samples.length, lines };
}

/** Expected ones must be recorded with the right fields (account matched by bank, see accountMatches); skipped and `ignored` ones must not be. */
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
  if (sample.ignored) {
    // Parsed, but the recorder must not record it (Android alert with no
    // matching account). Pass when nothing matching was recorded; don't
    // claim entries from `unclaimed` either way.
    const leaked = unclaimed.some(
      (t) => Math.abs(t.amount - expect.amount) < 0.005 && (t.description ?? null) === (recorded?.description ?? expect.merchant ?? t.description),
    );
    return { ok: !leaked, note: leaked ? "was recorded" : undefined };
  }
  const i = unclaimed.findIndex(
    (t) => Math.abs(t.amount - expect.amount) < 0.005 && (t.description ?? null) === (recorded?.description ?? expect.merchant ?? t.description),
  );
  if (i < 0) return { ok: false, note: "not recorded" };
  const [t] = unclaimed.splice(i, 1);

  const problems: string[] = [];
  const wantType = recorded?.type ?? expect.type;
  if (t.type !== wantType) problems.push(`type ${t.type}, want ${wantType}`);
  if (recorded?.category !== undefined && t.category !== recorded.category) {
    problems.push(`category ${t.category ?? "none"}, want ${recorded.category ?? "none"}`);
  }
  const name = (id: number | null) => (id != null ? accountNames.get(id) : null) ?? "no account";
  const where = t.type === "transfer" ? `${name(t.allocation_id)} → ${name(t.to_allocation_id)}` : name(t.allocation_id);
  if (recorded?.account !== undefined && !accountMatches(recorded.account, where)) problems.push(`in ${where}, want ${recorded.account}`);
  if (problems.length) return { ok: false, note: problems.join("; ") };

  return { ok: true, note: `→ ${where}` };
}

/** Every account line's balance, by "Account" or "Account · Line". */
async function lineBalances(): Promise<Map<string, number>> {
  const lines = await getAllAllocations();
  return new Map(lines.map((l) => [l.label ? `${l.account_name} · ${l.label}` : l.account_name, l.amount]));
}

const money = (n: number) => `RM${n.toFixed(2)}`;
