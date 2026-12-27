import {
  getDueRepeats,
  getRepeats,
  recordRepeat,
  repeatTransaction,
  type Frequency,
  type RepeatPatch,
  skipRepeat,
  stopRepeat,
  updateRepeat,
} from "@/local/recurring-service";
import type { TransactionInterface } from "@/interface/transaction";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applyCreatedTransaction } from "./transaction";

const REPEATS_KEY = ["repeats"];

/** Repeat edits only affect the repeating list - not transactions/assets/liabilities. */
function refreshRepeats(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: REPEATS_KEY });
}

/** Every repeat still running, soonest first. */
export const useRepeats = () => useQuery({ queryKey: [...REPEATS_KEY, "all"], queryFn: () => getRepeats() });

/** Repeats due today or earlier. Rechecked when the app comes back, since a day may have passed. */
export const useDueRepeats = () =>
  useQuery({ queryKey: [...REPEATS_KEY, "due"], queryFn: () => getDueRepeats(), refetchOnWindowFocus: true });

export const useRepeatTransaction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ txn, frequency }: { txn: TransactionInterface; frequency: Frequency }) =>
      repeatTransaction(txn, frequency),
    onSuccess: () => refreshRepeats(queryClient),
  });
};

export const useRecordRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => recordRepeat(id),
    onSuccess: (created) => {
      refreshRepeats(queryClient);
      applyCreatedTransaction(queryClient, created);
    },
  });
};

export const useSkipRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: ({ id, all }: { id: number; all?: boolean }) => skipRepeat(id, all), onSuccess: () => refreshRepeats(queryClient) });
};

export const useStopRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (id: number) => stopRepeat(id), onSuccess: () => refreshRepeats(queryClient) });
};

export const useUpdateRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: RepeatPatch }) => updateRepeat(id, patch),
    onSuccess: () => refreshRepeats(queryClient),
  });
};
