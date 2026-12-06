import { UpdateZakatTrackerRequest } from "@/interface/zakat";
import { getAllCategories, setHaulStart, upsertTracker } from "@/local/zakat-service";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export const useGetZakatCategories = () => {
  return useQuery({
    queryKey: ["zakat-categories"],
    queryFn: async () => {
      return getAllCategories();
    },
  });
};

export const useUpdateZakatTracker = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: UpdateZakatTrackerRequest) => {
      return upsertTracker(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["zakat-categories"] });
    },
  });
};

export const useSetHaulStart = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ category, isoDate }: { category: string; isoDate: string }) => {
      return setHaulStart(category, isoDate);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["zakat-categories"] });
    },
  });
};
