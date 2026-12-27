import type { TransactionInterface } from "@/interface/transaction";
import {
  acknowledgeTransaction as localAcknowledgeTransaction,
  createTransaction as localCreateTransaction,
  deleteTransaction as localDeleteTransaction,
  getAllTransactions,
  getRecentTransactionsForAsset,
  updateTransaction as localUpdateTransaction,
} from "@/local/transaction-service";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateAssetQueries } from "./asset";
import { learnFromLinkedTransaction } from "./transaction-capture";

const TRANSACTIONS_KEY = ["transactions"];
const RECENT_ASSET_KEY = ["transactions", "recent-asset"];

type CreateInput = Parameters<typeof localCreateTransaction>[0];
type UpdateInput = Parameters<typeof localUpdateTransaction>[1];

export const useGetTransactions = () => {
  return useQuery({
    queryKey: TRANSACTIONS_KEY,
    queryFn: getAllTransactions,
  });
};

/** Recent transactions touching one account (Home's account activity), not the whole ledger. */
export const useRecentTransactionsForAsset = (assetId: number | null) => {
  return useQuery({
    queryKey: [...RECENT_ASSET_KEY, assetId],
    queryFn: () => getRecentTransactionsForAsset(assetId as number, 50),
    enabled: assetId != null && assetId > 0,
  });
};

/** Newest local day first, then newest added within the day (same order as the local service). */
function sortTransactions(rows: TransactionInterface[]): TransactionInterface[] {
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? -Infinity : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  const days = new Map(sorted.map((r) => [r.id, dayOf(r.occurred_at)]));
  sorted.sort((a, b) => days.get(b.id)! - days.get(a.id)!);
  return sorted;
}

function patchTransactionCaches(
  queryClient: QueryClient,
  transform: (rows: TransactionInterface[]) => TransactionInterface[],
): void {
  const full = queryClient.getQueryData<TransactionInterface[]>(TRANSACTIONS_KEY);
  if (full) queryClient.setQueryData(TRANSACTIONS_KEY, transform(full));
  const recent = queryClient.getQueriesData<TransactionInterface[]>({ queryKey: RECENT_ASSET_KEY });
  for (const [key, rows] of recent) {
    if (rows) queryClient.setQueryData(key, transform(rows));
  }
}

/** Which derived queries a transaction change can actually affect. */
function invalidateDerivedForTransaction(
  queryClient: QueryClient,
  before: TransactionInterface | null,
  after: TransactionInterface | null,
): void {
  const touchedAccount =
    before?.allocation_id != null ||
    before?.to_allocation_id != null ||
    after?.allocation_id != null ||
    after?.to_allocation_id != null;
  if (touchedAccount) invalidateAssetQueries(queryClient);

  if (before?.liability_id != null || after?.liability_id != null) {
    queryClient.invalidateQueries({ queryKey: ["liabilities"] });
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("liabilities/") });
  }

  const taxRelevant = (t: TransactionInterface | null) =>
    t != null && (t.tax_relief_category != null || t.assessment_year != null);
  if (taxRelevant(before) || taxRelevant(after)) {
    queryClient.invalidateQueries({ queryKey: ["tax-relief-summary"] });
    queryClient.invalidateQueries({ queryKey: ["tax-relief-transactions"] });
  }
}

/** Everything a transaction change can affect, including linked account balances. */
export function invalidateTransactionQueries(queryClient: QueryClient) {
  // Also covers every ["transactions", ...] query.
  queryClient.invalidateQueries({ queryKey: TRANSACTIONS_KEY });
  // A transaction's tax-relief tag/amount/year can change here too, so any
  // Tax Relief screen showing a summary for an affected year needs to refetch.
  queryClient.invalidateQueries({ queryKey: ["tax-relief-summary"] });
  queryClient.invalidateQueries({ queryKey: ["tax-relief-transactions"] });
  // A transaction counted toward a commitment or debt changes its balance when edited or deleted.
  queryClient.invalidateQueries({ queryKey: ["liabilities"] });
  queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("liabilities/") });
  // A linked transaction moves its account's balance (and so zakat and goals).
  invalidateAssetQueries(queryClient);
}

/** Insert a newly created transaction into the cached ledger without refetching it all. */
export function applyCreatedTransaction(queryClient: QueryClient, created: TransactionInterface): void {
  patchTransactionCaches(queryClient, (rows) => sortTransactions([created, ...rows.filter((t) => t.id !== created.id)]));
  queryClient.invalidateQueries({ queryKey: RECENT_ASSET_KEY });
  invalidateDerivedForTransaction(queryClient, null, created);
}

export const useCreateTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateInput) => localCreateTransaction(data),
    onSuccess: (created) => applyCreatedTransaction(queryClient, created),
  });
};

export const useUpdateTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    onMutate: ({ id }) => ({
      previous: queryClient.getQueryData<TransactionInterface[]>(TRANSACTIONS_KEY)?.find((t) => t.id === id) ?? null,
    }),
    mutationFn: async ({ id, data }: { id: number; data: UpdateInput }) => {
      const updated = await localUpdateTransaction(id, data);
      // Linking an account to a captured transaction teaches it for next time.
      if (data.allocation_id != null) await learnFromLinkedTransaction(updated);
      return updated;
    },
    onSuccess: (updated, _vars, context) => {
      if (!updated) {
        invalidateTransactionQueries(queryClient);
        return;
      }
      const previous = context?.previous ?? null;
      patchTransactionCaches(queryClient, (rows) => sortTransactions(rows.map((t) => (t.id === updated.id ? updated : t))));
      queryClient.invalidateQueries({ queryKey: RECENT_ASSET_KEY });
      invalidateDerivedForTransaction(queryClient, previous, updated);
    },
  });
};

/** "Keep" on a possible-duplicate chip: clears the server soft-flag and updates the row in place. */
export const useAcknowledgeTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    onMutate: (id: number) => ({
      previous: queryClient.getQueryData<TransactionInterface[]>(TRANSACTIONS_KEY)?.find((t) => t.id === id) ?? null,
    }),
    mutationFn: (id: number) => localAcknowledgeTransaction(id),
    onSuccess: (updated, _id, context) => {
      if (!updated) {
        invalidateTransactionQueries(queryClient);
        return;
      }
      const previous = context?.previous ?? null;
      patchTransactionCaches(queryClient, (rows) => rows.map((t) => (t.id === updated.id ? updated : t)));
      invalidateDerivedForTransaction(queryClient, previous, updated);
    },
  });
};

export const useDeleteTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const previous = queryClient.getQueryData<TransactionInterface[]>(TRANSACTIONS_KEY)?.find((t) => t.id === id) ?? null;
      await localDeleteTransaction(id);
      return previous;
    },
    onSuccess: (previous, id) => {
      patchTransactionCaches(queryClient, (rows) => rows.filter((t) => t.id !== id));
      queryClient.invalidateQueries({ queryKey: RECENT_ASSET_KEY });
      if (previous) invalidateDerivedForTransaction(queryClient, previous, null);
      else invalidateTransactionQueries(queryClient);
    },
  });
};
