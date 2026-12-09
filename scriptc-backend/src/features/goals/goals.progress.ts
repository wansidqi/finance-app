import type { Row } from "../../shared/crud";

// Ported from mobile/local/goal-service.ts (computeGoalProgress). Pure: no database.
//
// A goal never stores a "saved" amount of its own. It RESERVES part of one or more
// allocations (goal_sources) and what it has saved is worked out on every read from what
// those allocations really hold now. When an allocation holds less than the goals reserving
// it, money is handed out in this order:
//   1. fixed reservations (earmark_amount set), by goal priority (list order);
//   2. "whatever is left" reservations (earmark_amount NULL), by goal priority.
// The reservation itself is never changed: the gap shows as a shortfall.

export interface BackingAllocation {
  value: number;
  label: string;
  account_id: number;
  account_name: string;
  category: string;
}

const EPS = 0.005;

function byPriority(a: Row, b: Row): number {
  const p = (a.priority as number) - (b.priority as number);
  return p !== 0 ? p : (a.id as number) - (b.id as number);
}

function newestFirst(a: Row, b: Row): number {
  const x = a.completed_at === null ? "" : (a.completed_at as string);
  const y = b.completed_at === null ? "" : (b.completed_at as string);
  if (x !== y) return x < y ? 1 : -1;
  return (b.id as number) - (a.id as number);
}

/** Goals in list order: active by priority, then completed (newest first). */
export function sortGoals(goals: Row[]): Row[] {
  const active = goals.filter((g) => g.status === "ACTIVE").sort(byPriority);
  const done = goals.filter((g) => g.status === "COMPLETED").sort(newestFirst);
  return active.concat(done);
}

function fillCompare(rank: Map<number, number>): (a: Row, b: Row) => number {
  return (a, b) => {
    const fixedFirst = Number(a.earmark_amount === null) - Number(b.earmark_amount === null);
    if (fixedFirst !== 0) return fixedFirst;
    const r = (rank.get(a.goal_id as number) as number) - (rank.get(b.goal_id as number) as number);
    return r !== 0 ? r : (a.id as number) - (b.id as number);
  };
}

function sum(rows: Row[], key: string): number {
  let t = 0;
  for (const r of rows) t += r[key] as number;
  return t;
}

/**
 * Derives every goal's progress from the allocations backing it. A source whose allocation
 * is absent (account gone or closed) counts as missing and backs nothing.
 */
export function computeGoalProgress(goals: Row[], sources: Row[], allocations: Map<number, BackingAllocation>): Row[] {
  const ordered = sortGoals(goals);
  const rank = new Map<number, number>();
  const activeIds = new Set<number>();
  ordered.forEach((g, i) => {
    rank.set(g.id as number, i);
    if (g.status === "ACTIVE") activeIds.add(g.id as number);
  });

  const remaining = new Map<number, number>();
  for (const [id, a] of allocations) remaining.set(id, Math.max(0, a.value));

  const live = sources.filter((s) => activeIds.has(s.goal_id as number));
  const fillOrder = live.slice().sort(fillCompare(rank));

  const progressById = new Map<number, Row>();
  for (const s of fillOrder) {
    const alloc = allocations.get(s.allocation_id as number);
    const avail = remaining.get(s.allocation_id as number) ?? 0;
    const earmark = s.earmark_amount as number | null;
    const backed = earmark === null ? avail : Math.min(earmark, avail);
    remaining.set(s.allocation_id as number, avail - backed);
    const shortfall = earmark === null ? 0 : Math.max(0, earmark - backed);
    progressById.set(s.id as number, {
      ...s,
      allocation_label: alloc === undefined ? "" : alloc.label,
      account_id: alloc === undefined ? null : alloc.account_id,
      account_name: alloc === undefined ? null : alloc.account_name,
      backed,
      shortfall: shortfall < EPS ? 0 : shortfall,
      missing: alloc === undefined,
    });
  }

  return ordered.map((g) => {
    const target = g.target_amount as number;
    if (g.status === "COMPLETED") {
      const current = g.completed_amount === null ? 0 : (g.completed_amount as number);
      return { ...g, sources: [], current, progress: target > 0 ? Math.min(1, current / target) : 1, shortfall: 0, reached: current + EPS >= target };
    }
    const own: Row[] = live
      .filter((s) => s.goal_id === g.id)
      .sort((a, b) => (a.id as number) - (b.id as number))
      .map((s) => progressById.get(s.id as number) as Row);
    const current = sum(own, "backed");
    return { ...g, sources: own, current, progress: target > 0 ? Math.min(1, current / target) : 1, shortfall: sum(own, "shortfall"), reached: current + EPS >= target };
  });
}
