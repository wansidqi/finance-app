import { GoalInput } from "@/interface/goal";
import {
  completeGoal,
  createGoal,
  deleteGoal,
  getGoals,
  getGoalSourceOptions,
  moveGoal,
  moveGoalToFolder,
  reopenGoal,
  updateGoal,
} from "@/local/goal-service";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

// Every goal query key starts with "goals", so one invalidation refreshes all
// of them (asset mutations invalidate it too, since progress follows balances).
const useInvalidateGoals = () => {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["goals"] });
};

export const useGetGoals = (enabled = true) =>
  useQuery({ queryKey: ["goals"], queryFn: getGoals, enabled });

export const useGetGoalSourceOptions = (excludeGoalId?: number, enabled = true) =>
  useQuery({
    queryKey: ["goals", "source-options", excludeGoalId ?? null],
    queryFn: () => getGoalSourceOptions(excludeGoalId),
    enabled,
  });

export const useCreateGoal = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: (data: GoalInput) => createGoal(data), onSuccess: invalidate });
};

export const useUpdateGoal = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<GoalInput> }) => updateGoal(id, data),
    onSuccess: invalidate,
  });
};

export const useDeleteGoal = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: (id: number) => deleteGoal(id), onSuccess: invalidate });
};

export const useCompleteGoal = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: (id: number) => completeGoal(id), onSuccess: invalidate });
};

export const useReopenGoal = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({ mutationFn: (id: number) => reopenGoal(id), onSuccess: invalidate });
};

export const useMoveGoal = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ id, direction }: { id: number; direction: -1 | 1 }) => moveGoal(id, direction),
    onSuccess: invalidate,
  });
};

export const useMoveGoalToFolder = () => {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ id, folder }: { id: number; folder: string | null }) => moveGoalToFolder(id, folder),
    onSuccess: invalidate,
  });
};
