import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readInt, readNumber, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { listAllocations } from "../assets/assets.service";
import { computeGoalProgress } from "./goals.progress";
import type { BackingAllocation } from "./goals.progress";
import { goalSourcesTable, goalsTable } from "./goals.model";

// Ported from mobile/local/goal-service.ts. All queries are scoped by userId.
// Goal sources are written only as part of a goal (create / PATCH with `sources`).

async function backingAllocations(userId: string): Promise<Map<number, BackingAllocation>> {
  const map = new Map<number, BackingAllocation>();
  for (const a of await listAllocations(userId)) {
    const label = a.label as string;
    map.set(a.id as number, {
      value: a.amount as number,
      label: label !== "" ? label : (a.account_name as string),
      account_id: a.asset_id as number,
      account_name: a.account_name as string,
      category: a.category === null ? "CASH" : (a.category as string),
    });
  }
  return map;
}

async function loadGoalsAndSources(userId: string): Promise<{ goals: Row[]; sources: Row[] }> {
  const goals = await crud.list(goalsTable, userId);
  const sources = await crud.list(goalSourcesTable, userId);
  return { goals, sources };
}

/** Every goal with its progress, in list order (active by priority, then completed). */
export async function list(userId: string): Promise<Row[]> {
  const { goals, sources } = await loadGoalsAndSources(userId);
  return computeGoalProgress(goals, sources, await backingAllocations(userId));
}

export async function getById(userId: string, id: number): Promise<Row | null> {
  const found = (await list(userId)).find((g) => g.id === id);
  return found === undefined ? null : found;
}

/**
 * Allocations a goal can draw from, with how much of each other active goals have already
 * reserved. Pass the goal being edited so its own reservations do not count against it.
 */
export async function sourceOptions(userId: string, excludeGoalId: number | null): Promise<Row[]> {
  const { goals, sources } = await loadGoalsAndSources(userId);
  const activeIds = new Set<number>();
  for (const g of goals) if (g.status === "ACTIVE") activeIds.add(g.id as number);
  const reserved = new Map<number, number>();
  for (const s of sources) {
    if (!activeIds.has(s.goal_id as number) || s.goal_id === excludeGoalId || s.earmark_amount === null) continue;
    reserved.set(s.allocation_id as number, (reserved.get(s.allocation_id as number) ?? 0) + (s.earmark_amount as number));
  }
  const out: Row[] = [];
  for (const [id, a] of await backingAllocations(userId)) {
    const r = reserved.get(id) ?? 0;
    out.push({
      allocation_id: id,
      account_id: a.account_id,
      account_name: a.account_name,
      label: a.label,
      category: a.category,
      value: a.value,
      reserved_by_others: r,
      free: Math.max(0, a.value - r),
    });
  }
  return out;
}

interface Fields {
  name?: string;
  icon?: string | null;
  target_amount?: number;
  target_date?: string | null;
  note?: string | null;
  folder?: string | null;
}

function emptyToNull(v: string | null): string | null {
  return v === null || v === "" ? null : v;
}

function validateFields(d: Body, partial: boolean): Fields {
  const out: Fields = {};
  const name = readString(d, "name");
  if (!partial || name !== undefined) {
    const trimmed = name === undefined || name === null ? "" : name.trim();
    if (trimmed === "") throw new HttpError(400, "goal name is required");
    out.name = trimmed;
  }
  const target = readNumber(d, "target_amount");
  if (!partial || target !== undefined) {
    if (target === undefined || target === null || target <= 0) throw new HttpError(400, "goal target must be more than 0");
    out.target_amount = target;
  }
  const icon = readString(d, "icon");
  if (icon !== undefined) out.icon = emptyToNull(icon);
  const date = readString(d, "target_date");
  if (date !== undefined) out.target_date = emptyToNull(date);
  const note = readString(d, "note");
  if (note !== undefined) out.note = note === null ? null : emptyToNull(note.trim());
  const folder = readString(d, "folder");
  if (folder !== undefined) out.folder = folder === null ? null : emptyToNull(folder.trim());
  return out;
}

interface SourceIn {
  allocation_id: number;
  earmark_amount: number | null;
}

async function validateSources(userId: string, raw: unknown): Promise<SourceIn[]> {
  if (!Array.isArray(raw)) throw new HttpError(400, "sources must be an array");
  const allocations = await backingAllocations(userId);
  const seen = new Set<number>();
  const out: SourceIn[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new HttpError(400, "each source must be an object");
    const s = item as Body;
    const allocationId = readInt(s, "allocation_id");
    if (allocationId === undefined || allocationId === null) throw new HttpError(400, "allocation_id is required");
    if (seen.has(allocationId)) throw new HttpError(400, "each allocation can only be added to a goal once");
    seen.add(allocationId);
    if (!allocations.has(allocationId)) throw new HttpError(400, "goal source allocation not found");
    const e = readNumber(s, "earmark_amount");
    if (e !== undefined && e !== null && e <= 0) throw new HttpError(400, "amount reserved from an allocation must be more than 0");
    out.push({ allocation_id: allocationId, earmark_amount: e === undefined ? null : e });
  }
  return out;
}

async function replaceSources(q: Q, userId: string, goalId: number, sources: SourceIn[]): Promise<void> {
  await q("DELETE FROM goal_sources WHERE goal_id = ? AND user_id = ?", [goalId, userId]);
  for (const s of sources) {
    await crud.create(goalSourcesTable, userId, { goal_id: goalId, allocation_id: s.allocation_id, earmark_amount: s.earmark_amount }, q);
  }
}

/** Locks the user's goal rows (and the gap after them) so priorities are handed out and renumbered one caller at a time. */
async function lockGoals(q: Q, userId: string): Promise<void> {
  await q("SELECT id FROM goals WHERE user_id = ? FOR UPDATE", [userId]);
}

async function nextPriority(q: Q, userId: string): Promise<number> {
  const rows = (await q("SELECT MAX(priority) AS p FROM goals WHERE status = 'ACTIVE' AND user_id = ?", [userId])) as Row[];
  const p = rows.length > 0 ? (rows[0].p as number | null) : null;
  return p === null ? 0 : p + 1;
}

/** Keeps active priorities a dense 0..n-1 after removals. */
async function renumberPriorities(q: Q, userId: string): Promise<void> {
  const active = (await q("SELECT id, priority FROM goals WHERE status = 'ACTIVE' AND user_id = ? ORDER BY priority ASC, id ASC", [userId])) as Row[];
  for (let k = 0; k < active.length; k++) {
    if (active[k].priority !== k) await q("UPDATE goals SET priority = ? WHERE id = ? AND user_id = ?", [k, active[k].id, userId]);
  }
}

export async function create(userId: string, data: Body): Promise<Row | null> {
  const f = validateFields(data, false);
  const sources = await validateSources(userId, data.sources === undefined ? [] : data.sources);
  // Offline outbox retry: a client_uuid already applied returns the existing row
  // (sync_dedup, written in this same transaction), so a lost ack never creates a duplicate.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  const id = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    await lockGoals(q, userId);
    const row = await crud.create(goalsTable, userId, {
      name: f.name,
      icon: f.icon === undefined ? null : f.icon,
      target_amount: f.target_amount,
      target_date: f.target_date === undefined ? null : f.target_date,
      note: f.note === undefined ? null : f.note,
      folder: f.folder === undefined ? null : f.folder,
      priority: await nextPriority(q, userId),
      status: "ACTIVE",
    }, q);
    const newId = row === null ? 0 : (row.id as number);
    await replaceSources(q, userId, newId, sources);
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'goal', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return getById(userId, id);
}

/** Updates fields; when `sources` is given it replaces the goal's sources entirely. */
export async function update(userId: string, id: number, data: Body): Promise<Row | null> {
  const existing = await crud.getById(goalsTable, userId, id);
  if (existing === null) return null;
  if (data.sources !== undefined && existing.status === "COMPLETED") {
    throw new HttpError(409, "a completed goal has no sources; reopen it first");
  }
  const f = validateFields(data, true);
  const sources = data.sources !== undefined ? await validateSources(userId, data.sources) : null;
  await transaction(async (q) => {
    await crud.update(goalsTable, userId, id, f as Body, q);
    if (sources !== null) await replaceSources(q, userId, id, sources);
  });
  return getById(userId, id);
}

export async function remove(userId: string, id: number): Promise<void> {
  await transaction(async (q) => {
    await lockGoals(q, userId);
    await q("DELETE FROM goal_sources WHERE goal_id = ? AND user_id = ?", [id, userId]);
    await q("DELETE FROM goals WHERE id = ? AND user_id = ?", [id, userId]);
    await renumberPriorities(q, userId);
  });
}

/**
 * The money was used for the goal: freeze what it held, mark it complete and release its
 * reservations so they stop counting against the accounts.
 */
export async function complete(userId: string, id: number): Promise<Row | null> {
  const goal = await getById(userId, id);
  if (goal === null) return null;
  if (goal.status === "COMPLETED") return goal;
  await transaction(async (q) => {
    await lockGoals(q, userId);
    await q("UPDATE goals SET status = 'COMPLETED', completed_amount = ?, completed_at = ? WHERE id = ? AND user_id = ?", [
      goal.current,
      new Date().toISOString(),
      id,
      userId,
    ]);
    await q("DELETE FROM goal_sources WHERE goal_id = ? AND user_id = ?", [id, userId]);
    await renumberPriorities(q, userId);
  });
  return getById(userId, id);
}

/** Back to active, at the bottom of the list, with no sources (they were released). */
export async function reopen(userId: string, id: number): Promise<Row | null> {
  const existing = await crud.getById(goalsTable, userId, id);
  if (existing === null) return null;
  if (existing.status === "COMPLETED") {
    await transaction(async (q) => {
      await lockGoals(q, userId);
      await q("UPDATE goals SET status = 'ACTIVE', completed_amount = NULL, completed_at = NULL, priority = ? WHERE id = ? AND user_id = ?", [
        await nextPriority(q, userId),
        id,
        userId,
      ]);
    });
  }
  return getById(userId, id);
}

/** Moves an active goal one place up (-1, funded sooner) or down (+1) in priority. */
export async function move(userId: string, id: number, data: Body): Promise<Row[]> {
  const direction = readInt(data, "direction");
  if (direction !== -1 && direction !== 1) throw new HttpError(400, "direction must be -1 or 1");
  await transaction(async (q) => {
    const active = (await q("SELECT id FROM goals WHERE status = 'ACTIVE' AND user_id = ? ORDER BY priority ASC, id ASC FOR UPDATE", [userId])) as Row[];
    const ids = active.map((g) => g.id as number);
    const i = ids.indexOf(id);
    const j = i + direction;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const other = ids[j];
    ids[j] = ids[i];
    ids[i] = other;
    for (let k = 0; k < ids.length; k++) await q("UPDATE goals SET priority = ? WHERE id = ? AND user_id = ?", [k, ids[k], userId]);
  });
  return list(userId);
}
