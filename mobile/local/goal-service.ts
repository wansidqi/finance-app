import { isServerMode, shouldUseLocalReads, withLocalExecution } from "./data-source";
import * as remote from "./remote/goals";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { enqueueOp } from "./sync-outbox";
import {
  Goal,
  GoalInput,
  GoalSource,
  GoalSourceInput,
  GoalSourceOption,
  GoalSourceProgress,
  GoalStatus,
  GoalWithProgress,
} from "@/interface/goal";
import { getAllAllocations } from "./asset-service";
import { getDb } from "./db";

// Model: a goal never stores a "saved" amount of its own. It RESERVES part of
// one or more allocations (goal_sources), and what it has saved is worked out
// on every read from what those allocations really hold now. Spending from an
// account therefore needs no bookkeeping on the goal side: lower the
// allocation and the goal's progress follows.
//
// When an allocation holds less than the goals reserving it, money is handed
// out in this order:
//   1. fixed reservations (earmark_amount set), by goal priority (list order);
//   2. "whatever is left" reservations (earmark_amount NULL), by goal priority.
// So spending first eats unreserved money, then the lowest-priority goals.
// The reservation itself is never changed: the gap shows as a shortfall.

/** What the calculation needs to know about one allocation. */
export interface BackingAllocation {
  value: number;
  label: string;
  account_id: number;
  account_name: string;
}

interface GoalRow {
  id: number;
  name: string;
  icon: string | null;
  target_amount: number;
  target_date: string | null;
  note: string | null;
  folder: string | null;
  priority: number;
  status: string;
  completed_amount: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string | null;
}

const EPS = 0.005;

function rowToGoal(r: GoalRow): Goal {
  return { ...r, status: (r.status === "COMPLETED" ? "COMPLETED" : "ACTIVE") as GoalStatus };
}

/** Goals in list order: active by priority, then completed (newest first). */
function sortGoals(goals: Goal[]): Goal[] {
  const active = goals.filter((g) => g.status === "ACTIVE").sort((a, b) => a.priority - b.priority || a.id - b.id);
  const done = goals
    .filter((g) => g.status === "COMPLETED")
    .sort((a, b) => String(b.completed_at ?? "").localeCompare(String(a.completed_at ?? "")) || b.id - a.id);
  return [...active, ...done];
}

/**
 * Pure: derives every goal's progress from the allocations backing it.
 * `allocations` holds the allocations that can back a goal (any line on an
 * account, including ones not counted in net worth or zakat); a source whose allocation is absent counts as missing.
 */
export function computeGoalProgress(
  goals: Goal[],
  sources: GoalSource[],
  allocations: Map<number, BackingAllocation>,
): GoalWithProgress[] {
  const ordered = sortGoals(goals);
  const rank = new Map(ordered.map((g, i) => [g.id, i]));
  const activeIds = new Set(ordered.filter((g) => g.status === "ACTIVE").map((g) => g.id));

  const remaining = new Map<number, number>();
  for (const [id, a] of allocations) remaining.set(id, Math.max(0, a.value));

  const live = sources.filter((s) => activeIds.has(s.goal_id));
  const fillOrder = [...live].sort((a, b) => {
    const fixedFirst = Number(a.earmark_amount == null) - Number(b.earmark_amount == null);
    return fixedFirst || rank.get(a.goal_id)! - rank.get(b.goal_id)! || a.id - b.id;
  });

  const progressById = new Map<number, GoalSourceProgress>();
  for (const s of fillOrder) {
    const alloc = allocations.get(s.allocation_id);
    const avail = remaining.get(s.allocation_id) ?? 0;
    const backed = s.earmark_amount == null ? avail : Math.min(s.earmark_amount, avail);
    remaining.set(s.allocation_id, avail - backed);
    const shortfall = s.earmark_amount == null ? 0 : Math.max(0, s.earmark_amount - backed);
    progressById.set(s.id, {
      ...s,
      allocation_label: alloc?.label ?? "",
      account_id: alloc?.account_id ?? null,
      account_name: alloc?.account_name ?? null,
      backed,
      shortfall: shortfall < EPS ? 0 : shortfall,
      missing: !alloc,
    });
  }

  return ordered.map((g) => {
    if (g.status === "COMPLETED") {
      const current = g.completed_amount ?? 0;
      return {
        ...g,
        sources: [],
        current,
        progress: g.target_amount > 0 ? Math.min(1, current / g.target_amount) : 1,
        shortfall: 0,
        reached: current + EPS >= g.target_amount,
      };
    }
    const own = live
      .filter((s) => s.goal_id === g.id)
      .sort((a, b) => a.id - b.id)
      .map((s) => progressById.get(s.id)!);
    const current = own.reduce((sum, s) => sum + s.backed, 0);
    const shortfall = own.reduce((sum, s) => sum + s.shortfall, 0);
    return {
      ...g,
      sources: own,
      current,
      progress: g.target_amount > 0 ? Math.min(1, current / g.target_amount) : 1,
      shortfall,
      reached: current + EPS >= g.target_amount,
    };
  });
}

// ------------------------------------------------------------------- loading

async function loadBackingAllocations(): Promise<
  Map<number, BackingAllocation & { category: string }>
> {
  const all = await getAllAllocations();
  const map = new Map<number, BackingAllocation & { category: string }>();
  for (const a of all) {
    map.set(a.id, {
      value: a.amount,
      label: a.label || a.account_name,
      account_id: a.asset_id,
      account_name: a.account_name,
      category: a.category,
    });
  }
  return map;
}

async function loadGoalsAndSources(): Promise<{ goals: Goal[]; sources: GoalSource[] }> {
  const db = await getDb();
  const goals = (await db.getAllAsync<GoalRow>("SELECT * FROM goals")).map(rowToGoal);
  const sources = await db.getAllAsync<GoalSource>(
    "SELECT id, goal_id, allocation_id, earmark_amount FROM goal_sources",
  );
  return { goals, sources };
}

/** Every goal with its progress, in list order (active by priority, then completed). */
export async function getGoals(): Promise<GoalWithProgress[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getGoals();
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const { goals, sources } = await loadGoalsAndSources();
  return computeGoalProgress(goals, sources, await loadBackingAllocations());
}

export async function getGoalById(id: number): Promise<GoalWithProgress | null> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getGoalById(id);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  return (await getGoals()).find((g) => g.id === id) ?? null;
}

/**
 * Allocations a goal can draw from, with how much of each other active goals
 * have already reserved. Pass the goal being edited so its own reservations
 * don't count against it.
 */
export async function getGoalSourceOptions(excludeGoalId?: number): Promise<GoalSourceOption[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getGoalSourceOptions(excludeGoalId);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const { goals, sources } = await loadGoalsAndSources();
  const activeIds = new Set(goals.filter((g) => g.status === "ACTIVE").map((g) => g.id));
  const reserved = new Map<number, number>();
  for (const s of sources) {
    if (!activeIds.has(s.goal_id) || s.goal_id === excludeGoalId || s.earmark_amount == null) continue;
    reserved.set(s.allocation_id, (reserved.get(s.allocation_id) ?? 0) + s.earmark_amount);
  }
  const allocations = await loadBackingAllocations();
  return [...allocations.entries()].map(([id, a]) => {
    const r = reserved.get(id) ?? 0;
    return {
      allocation_id: id,
      account_id: a.account_id,
      account_name: a.account_name,
      label: a.label,
      category: a.category,
      value: a.value,
      reserved_by_others: r,
      free: Math.max(0, a.value - r),
    };
  });
}

// ----------------------------------------------------------------- validation

function validateFields(data: Partial<GoalInput>, partial: boolean) {
  const out: { name?: string; icon?: string | null; target_amount?: number; target_date?: string | null; note?: string | null; folder?: string | null } = {};
  if (!partial || data.name !== undefined) {
    const name = (data.name ?? "").trim();
    if (!name) throw new Error("goal name is required");
    out.name = name;
  }
  if (!partial || data.target_amount !== undefined) {
    const t = data.target_amount;
    if (typeof t !== "number" || !Number.isFinite(t) || t <= 0) throw new Error("goal target must be more than 0");
    out.target_amount = t;
  }
  if (data.icon !== undefined) out.icon = data.icon || null;
  if (data.target_date !== undefined) out.target_date = data.target_date || null;
  if (data.note !== undefined) out.note = data.note?.trim() || null;
  if (data.folder !== undefined) out.folder = data.folder?.trim() || null;
  return out;
}

async function validateSources(sources: GoalSourceInput[]): Promise<GoalSourceInput[]> {
  const allocations = await loadBackingAllocations();
  const seen = new Set<number>();
  return sources.map((s) => {
    if (seen.has(s.allocation_id)) throw new Error("each allocation can only be added to a goal once");
    seen.add(s.allocation_id);
    if (!allocations.has(s.allocation_id)) throw new Error("goal source allocation not found");
    const e = s.earmark_amount;
    if (e != null && (typeof e !== "number" || !Number.isFinite(e) || e <= 0)) {
      throw new Error("amount reserved from an allocation must be more than 0");
    }
    return { allocation_id: s.allocation_id, earmark_amount: e ?? null };
  });
}

async function replaceSources(goalId: number, sources: GoalSourceInput[]): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM goal_sources WHERE goal_id = ?", goalId);
  for (const s of sources) {
    await db.runAsync(
      "INSERT INTO goal_sources (goal_id, allocation_id, earmark_amount) VALUES (?, ?, ?)",
      goalId,
      s.allocation_id,
      s.earmark_amount,
    );
  }
}

async function nextPriority(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ p: number | null }>(
    "SELECT MAX(priority) AS p FROM goals WHERE status = 'ACTIVE'",
  );
  return (row?.p ?? -1) + 1;
}

// --------------------------------------------------------------------- writes

export async function createGoal(data: GoalInput): Promise<GoalWithProgress> {
  if (isServerMode()) {
    try {
      return await remote.createGoal(data);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
      return withLocalExecution(async () => {
        const created = await createGoalLocal(data);
        // Sources may point at allocations created offline too; the flush
        // rewrites their ids when those creates are acked (ALLOCATION_REMAP_TARGETS).
        await enqueueOp("createGoal", { ...data, localGoalId: created.id });
        return created;
      });
    }
  }
  return createGoalLocal(data);
}

async function createGoalLocal(data: GoalInput): Promise<GoalWithProgress> {
  const f = validateFields(data, false);
  const sources = await validateSources(data.sources ?? []);
  const db = await getDb();
  const result = await db.runAsync(
    `INSERT INTO goals (name, icon, target_amount, target_date, note, folder, priority, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
    f.name!,
    f.icon ?? null,
    f.target_amount!,
    f.target_date ?? null,
    f.note ?? null,
    f.folder ?? null,
    await nextPriority(),
  );
  const id = result.lastInsertRowId;
  await replaceSources(id, sources);
  return (await getGoalById(id))!;
}

/** Updates fields; when `sources` is given it replaces the goal's sources entirely. */
export async function updateGoal(id: number, data: Partial<GoalInput>): Promise<GoalWithProgress> {
  if (isServerMode()) return remote.updateGoal(id, data);
  const db = await getDb();
  const existing = await db.getFirstAsync<GoalRow>("SELECT * FROM goals WHERE id = ?", id);
  if (!existing) throw new Error("goal not found");
  if (data.sources !== undefined && existing.status === "COMPLETED") {
    throw new Error("a completed goal has no sources; reopen it first");
  }
  const f = validateFields(data, true);
  const sources = data.sources !== undefined ? await validateSources(data.sources) : undefined;

  const set: string[] = [];
  const params: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(f)) {
    set.push(`${k} = ?`);
    params.push(v as string | number | null);
  }
  if (set.length > 0) {
    await db.runAsync(
      `UPDATE goals SET ${set.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      ...params,
      id,
    );
  }
  if (sources) await replaceSources(id, sources);
  return (await getGoalById(id))!;
}

export async function deleteGoal(id: number): Promise<void> {
  if (isServerMode()) return remote.deleteGoal(id);
  const db = await getDb();
  await db.runAsync("DELETE FROM goal_sources WHERE goal_id = ?", id);
  await db.runAsync("DELETE FROM goals WHERE id = ?", id);
  await renumberPriorities();
}

/**
 * The money was used for the goal (e.g. the wedding is paid): freeze what it
 * held, mark it complete and release its reservations so they stop counting
 * against the accounts.
 */
export async function completeGoal(id: number): Promise<GoalWithProgress> {
  if (isServerMode()) return remote.completeGoal(id);
  const goal = await getGoalById(id);
  if (!goal) throw new Error("goal not found");
  if (goal.status === "COMPLETED") return goal;
  const db = await getDb();
  await db.runAsync(
    `UPDATE goals SET status = 'COMPLETED', completed_amount = ?, completed_at = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    goal.current,
    new Date().toISOString(),
    id,
  );
  await db.runAsync("DELETE FROM goal_sources WHERE goal_id = ?", id);
  await renumberPriorities();
  return (await getGoalById(id))!;
}

/** Back to active, at the bottom of the list, with no sources (they were released). */
export async function reopenGoal(id: number): Promise<GoalWithProgress> {
  if (isServerMode()) return remote.reopenGoal(id);
  const db = await getDb();
  const existing = await db.getFirstAsync<GoalRow>("SELECT * FROM goals WHERE id = ?", id);
  if (!existing) throw new Error("goal not found");
  if (existing.status !== "COMPLETED") return (await getGoalById(id))!;
  await db.runAsync(
    `UPDATE goals SET status = 'ACTIVE', completed_amount = NULL, completed_at = NULL, priority = ?,
       updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    await nextPriority(),
    id,
  );
  return (await getGoalById(id))!;
}

/** Moves an active goal one place up (-1, funded sooner) or down (+1) in priority. */
export async function moveGoal(id: number, direction: -1 | 1): Promise<void> {
  if (isServerMode()) return remote.moveGoal(id, direction);
  const db = await getDb();
  const active = await db.getAllAsync<{ id: number }>(
    "SELECT id FROM goals WHERE status = 'ACTIVE' ORDER BY priority ASC, id ASC",
  );
  const ids = active.map((g) => g.id);
  const i = ids.indexOf(id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  for (let k = 0; k < ids.length; k++) {
    await db.runAsync("UPDATE goals SET priority = ? WHERE id = ?", k, ids[k]);
  }
}

/** Keeps active priorities a dense 0..n-1 after removals. */
async function renumberPriorities(): Promise<void> {
  const db = await getDb();
  const active = await db.getAllAsync<{ id: number; priority: number }>(
    "SELECT id, priority FROM goals WHERE status = 'ACTIVE' ORDER BY priority ASC, id ASC",
  );
  for (let k = 0; k < active.length; k++) {
    if (active[k].priority !== k) await db.runAsync("UPDATE goals SET priority = ? WHERE id = ?", k, active[k].id);
  }
}
