import {
  acknowledgeTransaction as localAcknowledgeTransaction,
  createTransaction as localCreateTransaction,
  deleteTransaction as localDeleteTransaction,
  getAllTransactions,
  updateTransaction as localUpdateTransaction,
} from "@/local/transaction-service";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateAssetQueries } from "./asset";
import { learnFromLinkedTransaction } from "./transaction-capture";

const TRANSACTIONS_KEY = ["transactions"];

type CreateInput = Parameters<typeof localCreateTransaction>[0];
type UpdateInput = Parameters<typeof localUpdateTransaction>[1];

export const useGetTransactions = () => {
  return useQuery({
    queryKey: TRANSACTIONS_KEY,
    queryFn: getAllTransactions,
  });
};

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

export const useCreateTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateInput) => localCreateTransaction(data),
    onSuccess: () => invalidateTransactionQueries(queryClient),
  });
};

export const useUpdateTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UpdateInput }) => {
      const updated = await localUpdateTransaction(id, data);
      // Linking an account to a captured transaction teaches it for next time.
      if (data.allocation_id != null) await learnFromLinkedTransaction(updated);
      return updated;
    },
    onSuccess: () => invalidateTransactionQueries(queryClient),
  });
};

/** "Keep" on a possible-duplicate chip: clears the server soft-flag and refreshes the list. */
export const useAcknowledgeTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => localAcknowledgeTransaction(id),
    onSuccess: () => invalidateTransactionQueries(queryClient),
  });
};

export const useDeleteTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => localDeleteTransaction(id),
    onSuccess: () => invalidateTransactionQueries(queryClient),
  });
};
