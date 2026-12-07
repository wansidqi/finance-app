import { TransactionInterface } from "@/interface/transaction";
import { backfillAccounts, getLinkableAccounts, learnAccountRule } from "@/local/capture-account-service";
import { parseCapturedEvent } from "@/local/capture-parser";
import { recordCapture } from "@/local/capture-recorder";
import { getAttentionTransactions, updateTransaction } from "@/local/transaction-service";
import { ackQueue, peekQueue } from "@/modules/transaction-capture";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateTransactionQueries } from "./transaction";

export const ATTENTION_KEY = ["transactions", "attention"];
export const LINKABLE_ACCOUNTS_KEY = ["assets/linkable-accounts"];

let running: Promise<number> | null = null;

/**
 * Records the payments the native side captured (Android alerts, iOS
 * shortcut runs) as transactions. Each is removed from the native queue only
 * once it has been recorded or judged not a payment, so nothing is lost if
 * the app is killed midway. Returns how many transactions were recorded.
 */
export function ingestCapturedEvents(): Promise<number> {
  if (!running) {
    running = (async () => {
      const events = peekQueue();
      if (events.length === 0) return 0;
      let recorded = 0;
      const handled: string[] = [];
      // Oldest first, so a transfer's second half finds its first half.
      for (const event of [...events].sort((a, b) => a.postedAt - b.postedAt)) {
        try {
          const parsed = parseCapturedEvent(event);
          if (parsed && (await recordCapture(event.source, parsed))) recorded++;
          handled.push(event.id);
        } catch (err) {
          // Leave it queued; the next run tries again.
          console.warn("Failed to record captured payment", err);
        }
      }
      ackQueue(handled);
      return recorded;
    })().finally(() => {
      running = null;
    });
  }
  return running;
}

/** Automatically recorded transactions flagged for a look. */
export const useAttentionTransactions = () =>
  useQuery({ queryKey: ATTENTION_KEY, queryFn: getAttentionTransactions });

/** Cash allocations a transaction can be linked to. */
export const useLinkableAccounts = () =>
  useQuery({ queryKey: LINKABLE_ACCOUNTS_KEY, queryFn: getLinkableAccounts });

/**
 * "Looks right": clears a flag. A transfer or duplicate flag on a transaction
 * that still has no account falls back to asking for one.
 */
export const useResolveAttention = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (txn: TransactionInterface) =>
      updateTransaction(txn.id, {
        attention: txn.attention !== "needs_account" && txn.allocation_id == null && txn.capture_source ? "needs_account" : null,
      }),
    onSuccess: () => invalidateTransactionQueries(queryClient),
  });
};

/**
 * Called after the user saves a captured transaction with an account: remember
 * that account for this app + card, and link the others waiting on it.
 */
export async function learnFromLinkedTransaction(txn: TransactionInterface | null): Promise<void> {
  if (!txn?.capture_app || txn.allocation_id == null) return;
  await learnAccountRule(txn.capture_app, txn.capture_hint, txn.allocation_id);
  await backfillAccounts(txn.capture_app);
}
