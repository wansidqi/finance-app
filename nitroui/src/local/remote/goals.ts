import type { GoalInput, GoalSourceOption, GoalSourceProgress, GoalWithProgress } from "@/interface/goal";
import { ServerApiError, serverDelete, serverGet, serverPatch, serverPost } from "../server-api";

// Server-mode implementations of local/goal-service.ts. Progress is derived on the server.

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function mapSource(s: any): GoalSourceProgress {
  return {
    id: Number(s.id),
    goal_id: Number(s.goal_id),
    allocation_id: Number(s.allocation_id),
    earmark_amount: numOrNull(s.earmark_amount),
    allocation_label: s.allocation_label ?? "",
    account_id: numOrNull(s.account_id),
    account_name: s.account_name ?? null,
    backed: Number(s.backed),
    shortfall: Number(s.shortfall),
    missing: !!s.missing,
  };
}

export function mapGoal(g: any): GoalWithProgress {
  return {
    id: Number(g.id),
    name: g.name,
    icon: g.icon ?? null,
    target_amount: Number(g.target_amount),
    target_date: g.target_date ?? null,
    note: g.note ?? null,
    folder: g.folder ?? null,
    priority: Number(g.priority),
    status: g.status === "COMPLETED" ? "COMPLETED" : "ACTIVE",
    completed_amount: numOrNull(g.completed_amount),
    completed_at: g.completed_at ?? null,
    created_at: g.created_at,
    updated_at: g.updated_at ?? null,
    sources: ((g.sources as any[]) ?? []).map(mapSource),
    current: Number(g.current),
    progress: Number(g.progress),
    shortfall: Number(g.shortfall),
    reached: !!g.reached,
  };
}

function notFoundAs(message: string) {
  return (err: unknown): never => {
    if (err instanceof ServerApiError && err.status === 404) throw new Error(message);
    throw err;
  };
}

export async function getGoals(): Promise<GoalWithProgress[]> {
  return (await serverGet<any[]>("/api/goals")).map(mapGoal);
}

export async function getGoalById(id: number): Promise<GoalWithProgress | null> {
  try {
    return mapGoal(await serverGet(`/api/goals/${id}`));
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) return null;
    throw err;
  }
}

export async function getGoalSourceOptions(excludeGoalId?: number): Promise<GoalSourceOption[]> {
  const rows = await serverGet<any[]>(excludeGoalId !== undefined ? `/api/goals/${excludeGoalId}/source-options` : "/api/goals/source-options");
  return rows.map((o) => ({
    allocation_id: Number(o.allocation_id),
    account_id: Number(o.account_id),
    account_name: o.account_name,
    label: o.label,
    category: o.category,
    value: Number(o.value),
    reserved_by_others: Number(o.reserved_by_others),
    free: Number(o.free),
  }));
}

export async function createGoal(
  data: GoalInput & {
    /** Offline outbox id set by the flush path; the server dedups retries on it. */
    client_uuid?: string;
  },
): Promise<GoalWithProgress> {
  return mapGoal(await serverPost("/api/goals", { ...data, sources: data.sources ?? [] }));
}

export async function updateGoal(id: number, data: Partial<GoalInput>): Promise<GoalWithProgress> {
  try {
    return mapGoal(await serverPatch(`/api/goals/${id}`, data));
  } catch (err) {
    return notFoundAs("goal not found")(err);
  }
}

export async function deleteGoal(id: number): Promise<void> {
  await serverDelete(`/api/goals/${id}`);
}

export async function completeGoal(id: number): Promise<GoalWithProgress> {
  try {
    return mapGoal(await serverPost(`/api/goals/${id}/complete`));
  } catch (err) {
    return notFoundAs("goal not found")(err);
  }
}

export async function reopenGoal(id: number): Promise<GoalWithProgress> {
  try {
    return mapGoal(await serverPost(`/api/goals/${id}/reopen`));
  } catch (err) {
    return notFoundAs("goal not found")(err);
  }
}

export async function moveGoal(id: number, direction: -1 | 1): Promise<void> {
  await serverPost(`/api/goals/${id}/move`, { direction });
}
