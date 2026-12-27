import type { QueryClient } from "@tanstack/react-query";
import { getAllAllocationsFromMirror, getAllAssetsFromMirror } from "@/local/asset-service";
import { getLinkableAccountsFromMirror } from "@/local/capture-account-service";
import { getAllLiabilitiesFromMirror } from "@/local/liability-service";
import { getDueRepeatsFromMirror, getRepeatsFromMirror } from "@/local/recurring-service";
import { getAllRemindersFromMirror } from "@/local/reminder-service";
import { getRecentTransactionsForAssetFromMirror, getAllTransactionsFromMirror } from "@/local/transaction-service";
import { getAllDocumentsFromMirror } from "@/local/vault-service";
import { getLastMirrorAt, getMirrorUserId } from "@/local/remote/offline";
import { getServerSession } from "@/local/server-session";

/**
 * Seeds the React Query cache with the last synced SQLite mirror so screens
 * paint immediately on cold start instead of waiting on the network. Every
 * entry is written with `updatedAt: 0` (already stale), so the normal
 * server-first query still refetches in the background and replaces it with
 * fresh data; if the network is down the query's own offline fallback returns
 * the mirror and the offline banner appears as before.
 *
 * Empty mirrors are skipped so a brand-new install still shows its normal
 * loading state rather than an empty flash. Best-effort: a read failure must
 * never block startup.
 */
export async function hydrateQueryCacheFromMirror(queryClient: QueryClient): Promise<void> {
  // No mirror stamp means this phone has never synced a signed-in account.
  const [stamp, mirrorUserId] = await Promise.all([
    getLastMirrorAt().catch(() => null),
    getMirrorUserId().catch(() => null),
  ]);
  if (!stamp) return;
  // Never paint the previous account's mirror after an account switch.
  const session = getServerSession();
  if (mirrorUserId && session && mirrorUserId !== session.userId) return;

  const tasks: Array<Promise<void>> = [];

  const seed = <T,>(key: readonly unknown[], read: () => Promise<T[]>): void => {
    tasks.push(
      read()
        .then((rows) => {
          if (rows.length > 0) queryClient.setQueryData(key, rows, { updatedAt: 0 });
        })
        .catch(() => {}),
    );
  };

  const assetsPromise = getAllAssetsFromMirror().catch(() => []);
  seed(["assets"], () => assetsPromise);
  seed(["assets/allocations"], getAllAllocationsFromMirror);
  seed(["transactions"], getAllTransactionsFromMirror);
  seed(["liabilities"], getAllLiabilitiesFromMirror);
  seed(["assets/linkable-accounts"], getLinkableAccountsFromMirror);
  seed(["repeats", "all"], getRepeatsFromMirror);
  seed(["repeats", "due"], () => getDueRepeatsFromMirror());
  seed(["reminders"], getAllRemindersFromMirror);
  seed(["vault-documents"], getAllDocumentsFromMirror);

  // Seed the Home account-activity query for the first active account too, so
  // Home does not wait on the network for its visible activity rows.
  tasks.push(
    assetsPromise
      .then(async (assets) => {
        const first = assets[0];
        if (!first) return;
        const rows = await getRecentTransactionsForAssetFromMirror(first.id, 50);
        if (rows.length > 0) queryClient.setQueryData(["transactions", "recent-asset", first.id], rows, { updatedAt: 0 });
      })
      .catch(() => {}),
  );

  await Promise.allSettled(tasks);
}
