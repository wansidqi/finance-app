import {
  getDueRepeats,
  getRepeats,
  recordRepeat,
  repeatMonthly,
  skipRepeat,
  stopRepeat,
} from "@/local/recurring-service";
import type { TransactionInterface } from "@/interface/transaction";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateTransactionQueries } from "./transaction";

const REPEATS_KEY = ["repeats"];

function refresh(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: REPEATS_KEY });
  invalidateTransactionQueries(queryClient);
}

/** Every repeat still running, soonest first. */
export const useRepeats = () => useQuery({ queryKey: [...REPEATS_KEY, "all"], queryFn: () => getRepeats() });

/** Repeats due today or earlier. Rechecked when the app comes back, since a day may have passed. */
export const useDueRepeats = () =>
  useQuery({ queryKey: [...REPEATS_KEY, "due"], queryFn: () => getDueRepeats(), refetchOnWindowFocus: true });

export const useRepeatMonthly = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (txn: TransactionInterface) => repeatMonthly(txn),
    onSuccess: () => refresh(queryClient),
  });
};

export const useRecordRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (id: number) => recordRepeat(id), onSuccess: () => refresh(queryClient) });
};

export const useSkipRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (id: number) => skipRepeat(id), onSuccess: () => refresh(queryClient) });
};

export const useStopRepeat = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (id: number) => stopRepeat(id), onSuccess: () => refresh(queryClient) });
};
