import { LiabilityInterface } from "@/interface/liability";
import {
  createLiability as localCreateLiability,
  deleteLiability as localDeleteLiability,
  getAllLiabilities,
  getLiabilityById,
  updateLiability as localUpdateLiability,
} from "@/local/liability-service";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { payLiability } from "@/local/commitment-payment";
import { applyLiabilityMatch, canUndoLiabilityMatch, undoLiabilityMatch } from "@/local/liability-matching";
import { invalidateTransactionQueries } from "./transaction";

export const useGetLiabilities = () => {
  return useQuery({
    queryKey: ["liabilities"],
    queryFn: async () => {
      return getAllLiabilities();
    },
  });
};

export const useGetLiabilitiesById = (id: any) => {
  return useQuery({
    queryKey: [`liabilities/${id}`],
    queryFn: async () => {
      return getLiabilityById(Number(id));
    },
  });
};

export const useCreateLiability = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<LiabilityInterface>) => {
      return localCreateLiability(data);
    },
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: ["liabilities"] });
    },
  });
};

export const useDeleteLiability = (id: any) => {
  const queryClient = useQueryClient();
  const nav = useDestinationNav();
  return useMutation({
    mutationFn: async () => {
      return localDeleteLiability(Number(id));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["liabilities"] });
      nav.back();
    },
  });
};

export const useUpdateLiabilityById = (id: any) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: number | string;
      data: Partial<LiabilityInterface>;
    }) => {
      return localUpdateLiability(Number(id), data);
    },
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: ["liabilities"] });
      queryClient.invalidateQueries({ queryKey: [`liabilities/${id}`] });
    },
  });
};

/**
 * Pay now: records the payment as an expense from the chosen account (and
 * remembers it), pays a debt down, and refreshes everything it touches.
 */
export const usePayLiability = (id: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payment: { amount: number; assetId: number | null; paidAt?: string }) => payLiability(id, payment),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["liabilities"] });
      queryClient.invalidateQueries({ queryKey: [`liabilities/${id}`] });
      invalidateTransactionQueries(queryClient);
    },
  });
};

/** Whether a linked expense can be unlinked (payments logged before that was tracked cannot). */
export const useCanUnlinkLiability = (transactionId: number | null | undefined) =>
  useQuery({
    queryKey: ["liabilities/unlinkable", transactionId],
    queryFn: () => canUndoLiabilityMatch(transactionId as number),
    enabled: transactionId != null,
  });

/** Counts a saved expense toward a commitment or debt, or takes that back. */
export const useLiabilityMatch = () => {
  const queryClient = useQueryClient();
  const done = () => {
    queryClient.invalidateQueries({ queryKey: ["liabilities"] });
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("liabilities/") });
    invalidateTransactionQueries(queryClient);
  };
  return {
    pick: useMutation({
      mutationFn: ({ transactionId, liabilityId }: { transactionId: number; liabilityId: number }) =>
        applyLiabilityMatch(transactionId, liabilityId),
      onSuccess: done,
    }),
    undo: useMutation({ mutationFn: (transactionId: number) => undoLiabilityMatch(transactionId), onSuccess: done }),
  };
};
