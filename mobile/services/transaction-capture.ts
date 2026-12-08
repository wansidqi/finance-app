import { TransactionInterface } from "@/interface/transaction";
import { getCaptureRulesForAccount, getLinkableAccounts, learnAccountRule } from "@/local/capture-account-service";
import { parseCapturedEvent } from "@/local/capture-parser";
import { linkWaitingCaptures, recordCapture } from "@/local/capture-recorder";
import { asFakeBankAlert } from "@/local/dev-capture-samples";
import { ackQueue, peekQueue } from "@/modules/transaction-capture";
import { useQuery } from "@tanstack/react-query";

export const LINKABLE_ACCOUNTS_KEY = ["assets/linkable-accounts"];

let running: Promise<number> | null = null;

/**
 * Records the payments the native side captured (Android alerts, iOS
 * shortcut runs) as transactions. Each is removed from the native queue only
 * once it has been recorded or judged not a payment, so nothing is lost if
 * the app is killed midway. Returns how many transactions were recorded or linked.
 */
export function ingestCapturedEvents(): Promise<number> {
  if (!running) {
    running = (async () => {
      // Payments captured before there was an account to put them in.
      let recorded = await linkWaitingCaptures();
      const failed = new Set<string>();
      // Alerts that land while a batch is being recorded are picked up by the next pass.
      for (let pass = 0; pass < 5; pass++) {
        const events = peekQueue().filter((e) => !failed.has(e.id));
        if (events.length === 0) break;
        const handled: string[] = [];
        // Oldest first, so a transfer's second half finds its first half.
        for (const event of [...events].sort((a, b) => a.postedAt - b.postedAt)) {
          try {
            const parsed = parseCapturedEvent(asFakeBankAlert(event));
            if (parsed && (await recordCapture(event.source, parsed))) recorded++;
            handled.push(event.id);
          } catch (err) {
            // Leave it queued; the next sync tries again.
            failed.add(event.id);
            console.warn("Failed to record captured payment", err);
          }
        }
        ackQueue(handled);
      }
      return recorded;
    })().finally(() => {
      running = null;
    });
  }
  return running;
}

/** Cash allocations a transaction can be linked to. */
export const useAccountCaptureRules = (assetId: number) =>
  useQuery({
    queryKey: ["assets/capture-rules", assetId],
    queryFn: () => getCaptureRulesForAccount(assetId),
  });

export const useLinkableAccounts = () =>
  useQuery({ queryKey: LINKABLE_ACCOUNTS_KEY, queryFn: getLinkableAccounts });

/**
 * Called after the user saves a captured transaction with an account: remember
 * that account for this app + card, so its next alerts go there.
 */
export async function learnFromLinkedTransaction(txn: TransactionInterface | null): Promise<void> {
  if (!txn?.capture_app || txn.allocation_id == null) return;
  await learnAccountRule(txn.capture_app, txn.capture_hint, txn.allocation_id);
}
