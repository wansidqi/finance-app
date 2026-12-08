import { BaseAsset } from "@/interface/asset";
import {
  addAllocation,
  deleteAllocation,
  getAllAllocations,
  getAllAssets,
  getAllocations,
  getAssetById,
  getAssetHistory,
  moveBetweenAllocations,
  reorderAssets,
  setAccountTotal,
  setDefaultAllocation,
  updateAllocation,
  createAsset as localCreateAsset,
  deleteAsset as localDeleteAsset,
  updateAsset as localUpdateAsset,
} from "@/local/asset-service";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDestinationNav } from "@/hooks/use-destination-nav";

/** Everything derived from accounts/allocations: lists, details, allocations, history, zakat. */
export const invalidateAssetQueries = (queryClient: QueryClient) => {
  queryClient.invalidateQueries({ queryKey: ["assets"] });
  queryClient.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("assets/"),
  });
  queryClient.invalidateQueries({ queryKey: ["zakat-categories"] });
  // Goal progress is derived from allocation values.
  queryClient.invalidateQueries({ queryKey: ["goals"] });
};

export const useGetAssets = () => {
  return useQuery({
    queryKey: ["assets"],
    queryFn: async () => {
      try {
        return await getAllAssets();
      } catch (error) {
        console.log(error);
      }
    },
  });
};

export const useGetAssetsById = (id: string | number) => {
  return useQuery({
    queryKey: [`assets/${id}`],
    queryFn: async () => {
      try {
        return await getAssetById(Number(id));
      } catch (error) {
        console.log(error);
      }
    },
  });
};

export const useGetAssetHistory = (assetId: string | number) => {
  return useQuery({
    queryKey: [`assets/${assetId}/history`],
    queryFn: async () => {
      try {
        return await getAssetHistory(Number(assetId));
      } catch (error) {
        console.log(error);
      }
    },
  });
};

export const useGetAllocations = (assetId: number) => {
  return useQuery({
    queryKey: [`assets/${assetId}/allocations`],
    queryFn: async () => {
      try {
        return await getAllocations(Number(assetId));
      } catch (error) {
        console.log(error);
      }
    },
  });
};

export const useGetAllAllocations = () => {
  return useQuery({
    queryKey: ["assets/allocations"],
    queryFn: async () => {
      try {
        return await getAllAllocations();
      } catch (error) {
        console.log(error);
      }
    },
  });
};

export const useAddAllocation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Parameters<typeof addAllocation>[0]) => addAllocation(data),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useUpdateAllocation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: number } & Parameters<typeof updateAllocation>[1]) => {
      const { id, ...data } = vars;
      return updateAllocation(id, data);
    },
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useDeleteAllocation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => deleteAllocation(id),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useCreateAsset = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Parameters<typeof localCreateAsset>[0]) => localCreateAsset(data),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useUpdateAsset = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<Omit<BaseAsset, "id">> & { id: number }) => {
      const { id, ...rest } = data;
      return localUpdateAsset(id, rest);
    },
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useDeleteAsset = (id: any) => {
  const queryClient = useQueryClient();
  const nav = useDestinationNav();

  return useMutation({
    mutationFn: async () => {
      return localDeleteAsset(Number(id));
    },
    onSuccess: () => {
      invalidateAssetQueries(queryClient);
      nav.back();
    },
  });
};

export const useSetDefaultAllocation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => setDefaultAllocation(id),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useReorderAssets = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => reorderAssets(ids),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useSetAccountTotal = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { assetId: number; total: number; allocationId: number }) =>
      setAccountTotal(v.assetId, v.total, v.allocationId),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};

export const useMoveBetweenAllocations = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { fromId: number; toId: number; amount: number }) => moveBetweenAllocations(v.fromId, v.toId, v.amount),
    onSuccess: () => invalidateAssetQueries(queryClient),
  });
};
