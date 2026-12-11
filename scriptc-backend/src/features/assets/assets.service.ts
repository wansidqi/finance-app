import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readBool, readInt, readNumber, readString, round2 } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { assetAllocationsTable, assetsTable, assetValueHistoryTable } from "./assets.model";

// Ported from mobile/local/asset-service.ts. An account (an `assets` row such as
// Maybank) holds allocations; the allocation carries the value, category, quantity,
// zakatable / "is mine" flags. The account's own price/quantity columns are legacy.
//
// Difference from the device: "live gold" allocations are valued from their stored
// amount here. The device multiplies quantity by the live gold price; the server has
// no price feed yet, so clients should keep sending a refreshed amount for those.
// No HTTP types here. Everything is scoped by userId.

const CATEGORIES = ["CASH", "GOLD", "STOCK", "CRYPTO"];

function num(v: unknown): number {
  return typeof v === "number" ? v : 0;
}

// ------------------------------------------------------------------ validation

function validateCategory(category: unknown): string {
  const c = String(category === undefined || category === null ? "" : category).toUpperCase();
  if (!CATEGORIES.includes(c)) throw new HttpError(400, "allocation category must be CASH, GOLD, STOCK or CRYPTO");
  return c;
}

function optionalNonNegative(v: number | null | undefined, what: string): number | null {
  if (v === undefined || v === null) return null;
  if (v < 0) throw new HttpError(400, "allocation " + what + " must be a number of 0 or more");
  return v;
}

interface AllocationInput {
  label?: string | null;
  category: unknown;
  amount?: number | null;
  quantity?: number | null;
  unit?: string | null;
  cost_basis?: number | null;
  is_zakatable?: boolean;
  is_mine?: boolean;
  use_live_gold_price?: boolean;
  note?: string | null;
}

interface AllocationFields {
  label: string;
  category: string;
  amount: number;
  quantity: number | null;
  unit: string | null;
  cost_basis: number | null;
  is_zakatable: boolean;
  is_mine: boolean;
  use_live_gold_price: boolean;
  note: string | null;
}

/** Validates a full allocation state (defaults already applied) and returns what to store. */
function validateAllocation(f: AllocationInput, keepStoredAmount: boolean, allowZero = false): AllocationFields {
  const category = validateCategory(f.category);
  const quantity = optionalNonNegative(f.quantity, "quantity");
  const cost = optionalNonNegative(f.cost_basis, "cost");
  const live = f.use_live_gold_price === true;
  let amount = 0;
  if (live) {
    if (quantity === null || quantity <= 0) throw new HttpError(400, "allocation live gold price needs a quantity above 0");
    amount = typeof f.amount === "number" ? f.amount : 0;
  } else if (keepStoredAmount && typeof f.amount === "number") {
    amount = f.amount; // untouched legacy zero amount
  } else {
    // Creating a line needs a real amount; editing may land on 0 (adjust can already reach it).
    if (typeof f.amount !== "number" || (f.amount === 0 && !allowZero)) throw new HttpError(400, "allocation amount must be a non-zero number");
    amount = f.amount;
  }
  return {
    label: f.label === undefined || f.label === null ? "" : f.label.trim(),
    category,
    amount,
    quantity,
    unit: f.unit === undefined ? null : f.unit,
    cost_basis: cost,
    is_zakatable: f.is_zakatable !== false,
    is_mine: f.is_mine !== false,
    use_live_gold_price: live,
    note: f.note === undefined ? null : f.note,
  };
}

function readAllocationInput(d: Body): Partial<AllocationInput> {
  return {
    label: readString(d, "label"),
    category: d.category,
    amount: readNumber(d, "amount"),
    quantity: readNumber(d, "quantity"),
    unit: readString(d, "unit"),
    cost_basis: readNumber(d, "cost_basis"),
    is_zakatable: readBool(d, "is_zakatable"),
    is_mine: readBool(d, "is_mine"),
    use_live_gold_price: readBool(d, "use_live_gold_price"),
    note: readString(d, "note"),
  };
}

// --------------------------------------------------------------------- helpers

async function rows(q: Q, sql: string, params: unknown[]): Promise<Row[]> {
  return (await q(sql, params)) as Row[];
}

/**
 * Locks the account row until the transaction ends. Everything that reads an account's lines and then writes
 * (move, set total, add/delete a line, the default line, the value history) takes this first, always before any
 * line row, so two phones take turns instead of both acting on the same stale numbers.
 */
async function lockAccount(q: Q, userId: string, assetId: number): Promise<boolean> {
  return (await rows(q, "SELECT id FROM assets WHERE id = ? AND user_id = ? FOR UPDATE", [assetId, userId])).length > 0;
}

/** Exactly one default (payment) line per account: the oldest becomes default if none is. */
async function ensureDefaultAllocation(q: Q, userId: string, assetId: number): Promise<void> {
  const has = await rows(q, "SELECT id FROM asset_allocations WHERE asset_id = ? AND user_id = ? AND is_default = 1 LIMIT 1", [assetId, userId]);
  if (has.length > 0) return;
  const first = await rows(q, "SELECT id FROM asset_allocations WHERE asset_id = ? AND user_id = ? ORDER BY created_at ASC, id ASC LIMIT 1", [assetId, userId]);
  if (first.length > 0) await q("UPDATE asset_allocations SET is_default = 1 WHERE id = ?", [first[0].id]);
}

/** Records the account's current effective total (is_mine lines); skips no-op snapshots. */
async function recordEffectiveHistory(q: Q, userId: string, assetId: number): Promise<void> {
  const exists = await rows(q, "SELECT id FROM assets WHERE id = ? AND user_id = ?", [assetId, userId]);
  if (exists.length === 0) return;
  const mine = await rows(q, "SELECT amount, quantity FROM asset_allocations WHERE asset_id = ? AND user_id = ? AND is_mine = 1 FOR UPDATE", [assetId, userId]);
  let price = 0;
  for (const m of mine) price += num(m.amount);
  const quantity = mine.length === 1 ? mine[0].quantity : null;
  const last = await rows(q, "SELECT price FROM asset_value_history WHERE asset_id = ? AND user_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1 FOR UPDATE", [assetId, userId]);
  if (last.length > 0 && last[0].price !== null && Math.abs(num(last[0].price) - price) < 0.005) return;
  await q("INSERT INTO asset_value_history (user_id, asset_id, quantity, price) VALUES (?, ?, ?, ?)", [userId, assetId, quantity, price]);
}

async function insertAllocation(q: Q, userId: string, assetId: number, f: AllocationFields): Promise<number> {
  const row = await crud.create(assetAllocationsTable, userId, {
    asset_id: assetId,
    label: f.label,
    category: f.category,
    amount: f.amount,
    quantity: f.quantity,
    unit: f.unit,
    cost_basis: f.cost_basis,
    is_zakatable: f.is_zakatable,
    is_mine: f.is_mine,
    use_live_gold_price: f.use_live_gold_price,
    note: f.note,
  }, q);
  return row === null ? 0 : (row.id as number);
}

function buildAccount(a: Row, allocations: Row[]): Row {
  const mine = allocations.filter((x) => x.is_mine === 1);
  const costed = mine.filter((x) => num(x.cost_basis) > 0);
  let cost = 0;
  let costedValue = 0;
  for (const x of costed) {
    cost += num(x.cost_basis);
    costedValue += num(x.amount);
  }
  const categories: string[] = [];
  for (const x of allocations) {
    const c = String(x.category === null ? "CASH" : x.category).toUpperCase();
    if (!categories.includes(c)) categories.push(c);
  }
  let price = 0;
  for (const x of mine) price += num(x.amount);
  let notMine = 0;
  for (const x of allocations) if (x.is_mine !== 1) notMine += num(x.amount);
  return {
    ...a,
    price,
    allocation_count: allocations.length,
    not_mine_total: notMine,
    profit_percent: cost > 0 ? ((costedValue - cost) / cost) * 100 : null,
    categories,
  };
}

// -------------------------------------------------------------------- accounts

export async function listAccounts(userId: string): Promise<Row[]> {
  const accounts = (await crud.list(assetsTable, userId, "sort_order IS NULL, sort_order, id")).filter((a) => a.status === "ACTIVE");
  const allocations = await crud.list(assetAllocationsTable, userId, "created_at, id");
  return accounts.map((a) => buildAccount(a, allocations.filter((x) => x.asset_id === a.id)));
}

export async function getAccount(userId: string, id: number): Promise<Row | null> {
  const account = await crud.getById(assetsTable, userId, id);
  if (account === null) return null;
  const allocations = (await crud.list(assetAllocationsTable, userId, "created_at, id")).filter((x) => x.asset_id === id);
  return buildAccount(account, allocations);
}

export async function createAccount(userId: string, data: Body): Promise<Row | null> {
  const nameIn = readString(data, "name");
  const name = nameIn === undefined || nameIn === null ? "" : nameIn.trim();
  if (name === "") throw new HttpError(400, "account name is required");
  const input = readAllocationInput(data);
  const live = input.use_live_gold_price === true;
  const hasAmount = typeof input.amount === "number" && input.amount > 0;
  const hasFirst = hasAmount || (live && typeof input.quantity === "number" && input.quantity > 0);
  // Validate first so a bad first allocation leaves no orphan account.
  const first = hasFirst ? validateAllocation({ ...input, category: input.category === undefined ? "CASH" : input.category }, false) : null;
  const legacyCategory = first !== null ? first.category : input.category !== undefined ? validateCategory(input.category) : "CASH";
  // Offline outbox retry: a client_uuid already applied returns the existing
  // account (sync_dedup, written in this same transaction), so a lost ack never creates a duplicate.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");

  const id = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    const account = await crud.create(assetsTable, userId, {
      platform: readString(data, "platform"),
      category: legacyCategory,
      name,
      note: readString(data, "note"),
      status: "ACTIVE",
    }, q);
    const accountId = account === null ? 0 : (account.id as number);
    if (first !== null) {
      await insertAllocation(q, userId, accountId, first);
      await ensureDefaultAllocation(q, userId, accountId);
      await recordEffectiveHistory(q, userId, accountId);
    }
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'asset', ?)", [userId, clientUuid, accountId]);
    }
    return accountId;
  })) as number;
  return getAccount(userId, id);
}

export async function updateAccount(userId: string, id: number, data: Body): Promise<Row | null> {
  const existing = await getAccount(userId, id);
  if (existing === null) return null;
  const patch: Body = {};
  const name = readString(data, "name");
  if (name !== undefined) {
    if (name === null || name.trim() === "") throw new HttpError(400, "account name is required");
    patch.name = name.trim();
  }
  const platform = readString(data, "platform");
  if (platform !== undefined) patch.platform = platform;
  const note = readString(data, "note");
  if (note !== undefined) patch.note = note;
  if (Object.keys(patch).length === 0) return existing;
  await crud.update(assetsTable, userId, id, patch);
  return getAccount(userId, id);
}

export async function deleteAccount(userId: string, id: number): Promise<void> {
  await transaction(async (q) => {
    await q("DELETE FROM asset_value_history WHERE asset_id = ? AND user_id = ?", [id, userId]);
    // Goal reservations on this account's allocations go with them.
    await q("DELETE FROM goal_sources WHERE user_id = ? AND allocation_id IN (SELECT id FROM asset_allocations WHERE asset_id = ? AND user_id = ?)", [userId, id, userId]);
    await q("DELETE FROM asset_allocations WHERE asset_id = ? AND user_id = ?", [id, userId]);
    await q("DELETE FROM asset_items WHERE asset_id = ? AND user_id = ?", [id, userId]);
    await q("DELETE FROM assets WHERE id = ? AND user_id = ?", [id, userId]);
  });
}

/** Saves the order of the account cards: ids first to last. */
export async function reorderAccounts(userId: string, ids: unknown): Promise<void> {
  if (!Array.isArray(ids)) throw new HttpError(400, "ids must be an array of account ids");
  for (const v of ids) if (typeof v !== "number" || !Number.isInteger(v)) throw new HttpError(400, "ids must be integers");
  await transaction(async (q) => {
    for (let i = 0; i < ids.length; i++) {
      await q("UPDATE assets SET sort_order = ? WHERE id = ? AND user_id = ?", [i, ids[i], userId]);
    }
  });
}

/** Value history for an account, newest first. */
export async function accountHistory(userId: string, assetId: number): Promise<Row[]> {
  const all = await crud.list(assetValueHistoryTable, userId, "recorded_at DESC, id DESC");
  return all.filter((r) => r.asset_id === assetId);
}

// ----------------------------------------------------------------- allocations

/** Allocations of every ACTIVE account, oldest first, with their account's name/platform. */
export async function listAllocations(userId: string): Promise<Row[]> {
  const accounts = (await crud.list(assetsTable, userId)).filter((a) => a.status === "ACTIVE");
  const all = await crud.list(assetAllocationsTable, userId, "created_at, id");
  const out: Row[] = [];
  for (const a of all) {
    const account = accounts.find((x) => x.id === a.asset_id);
    if (account !== undefined) out.push({ ...a, account_name: account.name, account_platform: account.platform });
  }
  return out;
}

export async function listAccountAllocations(userId: string, assetId: number): Promise<Row[]> {
  return (await crud.list(assetAllocationsTable, userId, "created_at, id")).filter((a) => a.asset_id === assetId);
}

export async function addAllocation(userId: string, data: Body): Promise<Row | null> {
  const assetId = readInt(data, "asset_id");
  if (assetId === undefined || assetId === null) throw new HttpError(400, "asset_id is required");
  const fields = validateAllocation(readAllocationInput(data) as AllocationInput, false);
  // Offline outbox retry: a client_uuid already applied returns the existing
  // allocation (sync_dedup, written in this same transaction), so a lost ack never creates a duplicate.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  const id = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    if (!(await lockAccount(q, userId, assetId))) throw new HttpError(404, "account not found");
    const newId = await insertAllocation(q, userId, assetId, fields);
    // An account created without an amount gets its default from its first allocation.
    await ensureDefaultAllocation(q, userId, assetId);
    await recordEffectiveHistory(q, userId, assetId);
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'allocation', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return crud.getById(assetAllocationsTable, userId, id);
}

export async function updateAllocation(userId: string, id: number, data: Body): Promise<Row | null> {
  const existing = await crud.getById(assetAllocationsTable, userId, id);
  if (existing === null) return null;
  const input = readAllocationInput(data);
  const f = validateAllocation({
    label: input.label !== undefined ? input.label : (existing.label as string),
    category: input.category !== undefined ? input.category : existing.category === null ? "CASH" : existing.category,
    amount: input.amount !== undefined ? input.amount : (existing.amount as number),
    quantity: input.quantity !== undefined ? input.quantity : (existing.quantity as number | null),
    unit: input.unit !== undefined ? input.unit : (existing.unit as string | null),
    cost_basis: input.cost_basis !== undefined ? input.cost_basis : (existing.cost_basis as number | null),
    is_zakatable: input.is_zakatable !== undefined ? input.is_zakatable : existing.is_zakatable === 1,
    is_mine: input.is_mine !== undefined ? input.is_mine : existing.is_mine === 1,
    use_live_gold_price: input.use_live_gold_price !== undefined ? input.use_live_gold_price : existing.use_live_gold_price === 1,
    note: input.note !== undefined ? input.note : (existing.note as string | null),
  }, input.amount === undefined, true);
  // Under live gold the stored amount is irrelevant: keep what was there unless given.
  const amount = f.use_live_gold_price && input.amount === undefined ? (existing.amount as number) : f.amount;
  await transaction(async (q) => {
    await crud.update(assetAllocationsTable, userId, id, {
      label: f.label, category: f.category, amount, quantity: f.quantity, unit: f.unit, cost_basis: f.cost_basis,
      is_zakatable: f.is_zakatable, is_mine: f.is_mine, use_live_gold_price: f.use_live_gold_price, note: f.note,
    }, q);
    await recordEffectiveHistory(q, userId, existing.asset_id as number);
  });
  return crud.getById(assetAllocationsTable, userId, id);
}

/**
 * Moves an allocation's balance by delta (RM, + in / - out) for a linked transaction.
 * Skips live-gold lines (their amount is derived). Allows reaching zero or below: a
 * balance is whatever the money says. Returns whether it applied. Runs on the caller's
 * transaction so the balance and the transaction row change together.
 */
export async function adjustAllocationBalance(q: Q, userId: string, id: number, delta: number): Promise<boolean> {
  if (!Number.isFinite(delta) || delta === 0) return false;
  const found = await rows(q, "SELECT asset_id, use_live_gold_price FROM asset_allocations WHERE id = ? AND user_id = ?", [id, userId]);
  if (found.length === 0 || found[0].use_live_gold_price === 1) return false;
  await lockAccount(q, userId, found[0].asset_id as number);
  await q("UPDATE asset_allocations SET amount = ROUND(amount + ?, 2) WHERE id = ? AND user_id = ?", [delta, id, userId]);
  await recordEffectiveHistory(q, userId, found[0].asset_id as number);
  return true;
}

/** Adds delta (may be negative) to a line's amount in one statement, so two phones cannot lose an update. False for a missing or live-gold line. */
export async function adjustBalance(userId: string, id: number, delta: number): Promise<boolean> {
  return (await transaction((q) => adjustAllocationBalance(q, userId, id, delta))) as boolean;
}

export async function deleteAllocation(userId: string, id: number): Promise<void> {
  await transaction(async (q) => {
    const existing = await rows(q, "SELECT asset_id FROM asset_allocations WHERE id = ? AND user_id = ?", [id, userId]);
    if (existing.length === 0) return;
    const assetId = existing[0].asset_id as number;
    await lockAccount(q, userId, assetId);
    await q("DELETE FROM goal_sources WHERE allocation_id = ? AND user_id = ?", [id, userId]);
    await q("DELETE FROM asset_allocations WHERE id = ? AND user_id = ?", [id, userId]);
    // Deleting the default line hands the role to the next oldest one.
    await ensureDefaultAllocation(q, userId, assetId);
    await recordEffectiveHistory(q, userId, assetId);
  });
}

/** Makes this allocation its account's default (payment) line. */
export async function setDefaultAllocation(userId: string, id: number): Promise<Row | null> {
  const row = await crud.getById(assetAllocationsTable, userId, id);
  if (row === null) return null;
  await transaction(async (q) => {
    await lockAccount(q, userId, row.asset_id as number);
    await q("UPDATE asset_allocations SET is_default = (id = ?) WHERE asset_id = ? AND user_id = ?", [id, row.asset_id, userId]);
  });
  return crud.getById(assetAllocationsTable, userId, id);
}

/**
 * Sets an account's total without the caller working out the difference: the gap
 * between newTotal and what all its lines (held-for-others included) hold now goes on
 * the chosen line. Live-gold lines can't take it. Returns the change in RM.
 */
export async function setAccountTotal(userId: string, assetId: number, newTotal: number, targetAllocationId: number): Promise<number> {
  return (await transaction(async (q) => {
    await lockAccount(q, userId, assetId);
    const all = await rows(q, "SELECT id, amount, use_live_gold_price FROM asset_allocations WHERE asset_id = ? AND user_id = ? FOR UPDATE", [assetId, userId]);
    const target = all.find((a) => a.id === targetAllocationId);
    if (target === undefined) throw new HttpError(404, "allocation not found in this account");
    if (target.use_live_gold_price === 1) throw new HttpError(400, "a live gold line can't take the difference");
    let current = 0;
    for (const a of all) current += num(a.amount);
    const delta = round2(newTotal - current);
    if (delta !== 0) await adjustAllocationBalance(q, userId, targetAllocationId, delta);
    return delta;
  })) as number;
}

/**
 * Moves amount RM between two lines of one account. Not a transaction: no money enters
 * or leaves the account. Neither line may be live-gold, and the source can't go below zero.
 */
export async function moveBetweenAllocations(userId: string, fromId: number, toId: number, amount: number): Promise<void> {
  const value = round2(amount);
  if (!Number.isFinite(value) || value <= 0) throw new HttpError(400, "amount must be more than zero");
  if (fromId === toId) throw new HttpError(400, "pick two different lines");
  await transaction(async (q) => {
    const lines = await rows(q, "SELECT asset_id FROM asset_allocations WHERE id IN (?, ?) AND user_id = ?", [fromId, toId, userId]);
    if (lines.length > 0) await lockAccount(q, userId, lines[0].asset_id as number);
    const found = await rows(q, "SELECT id, asset_id, amount, use_live_gold_price FROM asset_allocations WHERE id IN (?, ?) AND user_id = ? FOR UPDATE", [fromId, toId, userId]);
    const from = found.find((r) => r.id === fromId);
    const to = found.find((r) => r.id === toId);
    if (from === undefined || to === undefined) throw new HttpError(404, "allocation not found");
    if (from.asset_id !== to.asset_id) throw new HttpError(400, "both lines must be in the same account");
    if (from.use_live_gold_price === 1 || to.use_live_gold_price === 1) throw new HttpError(400, "a live gold line can't be moved to or from");
    if (value > round2(num(from.amount))) throw new HttpError(400, "that's more than the line holds");
    await q(
      "UPDATE asset_allocations SET amount = ROUND(amount + CASE WHEN id = ? THEN -? ELSE ? END, 2) WHERE id IN (?, ?) AND user_id = ?",
      [fromId, value, value, fromId, toId, userId],
    );
    // Total unchanged, so no history entry (matches the device).
  });
}
