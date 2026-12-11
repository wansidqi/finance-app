import { AssetAllocation, AssetCategory, AssetInterface } from "@/interface/asset";
import { SQLiteBindValue } from "expo-sqlite";
import { getDb } from "./db";
import { pricePerGram as goldPricePerGram } from "./nisab";
import { shouldUseLocalReads, shouldUseLocalWrites } from "./data-source";
import * as remote from "./remote/asset";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { enqueueOp } from "./sync-outbox";

// Model: Account (one `assets` row, a named place like Luno or Maybank) holds
// ALLOCATIONS. The allocation is the single unit carrying value, category,
// quantity/cost, zakatable and "is mine" switches. The account itself has no
// category/amount: the legacy assets.price/quantity/unit/cost_basis/
// is_calculate/use_live_gold_price columns and the asset_items table are
// ignored (never written) since migration 17.

export type { AssetAllocation };

const CATEGORIES: AssetCategory[] = ["CASH", "GOLD", "STOCK", "CRYPTO"];

interface AssetRow {
  id: number;
  platform: string | null;
  category: string;
  name: string;
  note: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
  sort_order: number | null;
}

interface AllocationRow {
  id: number;
  asset_id: number;
  label: string;
  category: string | null;
  amount: number;
  quantity: number | null;
  unit: string | null;
  cost_basis: number | null;
  is_zakatable: number;
  is_mine: number;
  use_live_gold_price: number;
  note: string | null;
  is_default: number;
  created_at: string;
  updated_at: string | null;
}

const ALLOCATION_COLUMNS =
  "id, asset_id, label, category, amount, quantity, unit, cost_basis, is_zakatable, is_mine, use_live_gold_price, note, is_default, created_at, updated_at";

/** Live-gold rule: quantity (grams) x price per gram. */
function liveGoldValue(live: boolean, quantity: number | null, gramPrice: number): number | null {
  return live && quantity != null ? quantity * gramPrice : null;
}

function rowToAllocation(r: AllocationRow, gramPrice: number): AssetAllocation {
  const live = !!r.use_live_gold_price;
  return {
    id: r.id,
    asset_id: r.asset_id,
    label: r.label ?? "",
    category: ((r.category ?? "CASH").toUpperCase() as AssetCategory),
    amount: liveGoldValue(live, r.quantity, gramPrice) ?? r.amount,
    quantity: r.quantity,
    unit: r.unit,
    cost_basis: r.cost_basis,
    is_zakatable: !!r.is_zakatable,
    is_mine: !!r.is_mine,
    use_live_gold_price: live,
    note: r.note,
    is_default: !!r.is_default,
    created_at: r.created_at,
    updated_at: r.updated_at ?? null,
  };
}

/**
 * Keeps exactly one default (payment) line per account: if the account has
 * allocations but none is default, its first (oldest) one becomes default.
 * Called after every change that can leave an account without one.
 */
async function ensureDefaultAllocation(assetId: number): Promise<void> {
  const db = await getDb();
  const has = await db.getFirstAsync<{ id: number }>(
    "SELECT id FROM asset_allocations WHERE asset_id = ? AND is_default = 1 LIMIT 1",
    assetId,
  );
  if (has) return;
  await db.runAsync(
    `UPDATE asset_allocations SET is_default = 1 WHERE id = (
       SELECT id FROM asset_allocations WHERE asset_id = ? ORDER BY created_at ASC, id ASC LIMIT 1
     )`,
    assetId,
  );
}

async function loadAllocations(assetId: number | undefined, gramPrice: number): Promise<AssetAllocation[]> {
  const db = await getDb();
  const sql = `SELECT ${ALLOCATION_COLUMNS} FROM asset_allocations ${
    assetId != null ? "WHERE asset_id = ?" : ""
  } ORDER BY created_at ASC, id ASC`;
  const rows =
    assetId != null ? await db.getAllAsync<AllocationRow>(sql, assetId) : await db.getAllAsync<AllocationRow>(sql);
  return rows.map((r) => rowToAllocation(r, gramPrice));
}

function groupByAccount(allocations: AssetAllocation[]): Map<number, AssetAllocation[]> {
  const map = new Map<number, AssetAllocation[]>();
  for (const a of allocations) {
    const list = map.get(a.asset_id) ?? [];
    list.push(a);
    map.set(a.asset_id, list);
  }
  return map;
}

function buildAccount(row: AssetRow, allocations: AssetAllocation[] = []): AssetInterface {
  const mine = allocations.filter((a) => a.is_mine);
  const costed = mine.filter((a) => (a.cost_basis ?? 0) > 0);
  const cost = costed.reduce((s, a) => s + a.cost_basis!, 0);
  const costedValue = costed.reduce((s, a) => s + a.amount, 0);
  const categories: AssetCategory[] = [];
  for (const a of allocations) if (!categories.includes(a.category)) categories.push(a.category);
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    note: row.note,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    sort_order: row.sort_order ?? null,
    price: mine.reduce((s, a) => s + a.amount, 0),
    allocation_count: allocations.length,
    not_mine_total: allocations.filter((a) => !a.is_mine).reduce((s, a) => s + a.amount, 0),
    profit_percent: cost > 0 ? ((costedValue - cost) / cost) * 100 : null,
    categories,
  };
}

export interface AssetHistoryEntry {
  id: number;
  asset_id: number;
  quantity: number | null;
  price: number | null;
  recorded_at: string;
}

/** Records the account's current effective total (is_mine allocations). */
async function recordEffectiveHistory(assetId: number): Promise<void> {
  const db = await getDb();
  const exists = await db.getFirstAsync<{ id: number }>("SELECT id FROM assets WHERE id = ?", assetId);
  if (!exists) return;
  const mine = (await loadAllocations(assetId, await goldPricePerGram())).filter((a) => a.is_mine);
  const price = mine.reduce((s, a) => s + a.amount, 0);
  const quantity = mine.length === 1 ? mine[0].quantity : null;
  // Skip no-op snapshots (e.g. editing a label or toggling a non-counted
  // allocation) so the history only lists real value changes.
  const last = await db.getFirstAsync<{ price: number | null }>(
    "SELECT price FROM asset_value_history WHERE asset_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1",
    assetId,
  );
  if (last && last.price !== null && Math.abs(last.price - price) < 0.005) return;
  await db.runAsync(
    "INSERT INTO asset_value_history (asset_id, quantity, price) VALUES (?, ?, ?)",
    assetId,
    quantity,
    price,
  );
}

/** Value history for an account, newest first. */
export async function getAssetHistory(assetId: number): Promise<AssetHistoryEntry[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAssetHistory(assetId);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  return db.getAllAsync<AssetHistoryEntry>(
    "SELECT id, asset_id, quantity, price, recorded_at FROM asset_value_history WHERE asset_id = ? ORDER BY recorded_at DESC, id DESC",
    assetId,
  );
}

export async function getAllAssets(): Promise<AssetInterface[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAllAssets(goldPricePerGram);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  const rows = await db.getAllAsync<AssetRow>("SELECT * FROM assets WHERE status = 'ACTIVE'");
  const byAccount = groupByAccount(await loadAllocations(undefined, await goldPricePerGram()));
  return rows.map((r) => buildAccount(r, byAccount.get(r.id)));
}

export async function getAssetById(id: number): Promise<AssetInterface | null> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAssetById(id, goldPricePerGram);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  const row = await db.getFirstAsync<AssetRow>("SELECT * FROM assets WHERE id = ?", id);
  if (!row) return null;
  return buildAccount(row, await loadAllocations(id, await goldPricePerGram()));
}

// ----------------------------------------------------------------- validation

function validateCategory(category: unknown): AssetCategory {
  const c = String(category ?? "").toUpperCase() as AssetCategory;
  if (!CATEGORIES.includes(c)) throw new Error("allocation category must be CASH, GOLD, STOCK or CRYPTO");
  return c;
}

function validateOptionalNumber(v: number | null | undefined, what: string): number | null {
  if (v == null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw new Error(`allocation ${what} must be a number of 0 or more`);
  }
  return v;
}

interface AllocationFields {
  label: string;
  category: AssetCategory;
  amount: number;
  quantity: number | null;
  unit: string | null;
  cost_basis: number | null;
  is_zakatable: boolean;
  is_mine: boolean;
  use_live_gold_price: boolean;
  note: string | null;
}

/** Validates a full allocation state (defaults already applied) and returns the values to store. */
function validateAllocation(
  f: {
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
  },
  keepStoredAmount = false,
): AllocationFields {
  const category = validateCategory(f.category);
  const quantity = validateOptionalNumber(f.quantity, "quantity");
  const cost = validateOptionalNumber(f.cost_basis, "cost");
  const live = f.use_live_gold_price === true;
  let amount = 0;
  if (live) {
    if (quantity == null || quantity <= 0) throw new Error("allocation live gold price needs a quantity above 0");
    amount = typeof f.amount === "number" && Number.isFinite(f.amount) ? f.amount : 0;
  } else if (keepStoredAmount && typeof f.amount === "number" && Number.isFinite(f.amount)) {
    amount = f.amount; // untouched legacy zero amount (e.g. a migrated item with no value)
  } else {
    if (typeof f.amount !== "number" || !Number.isFinite(f.amount) || f.amount === 0) {
      throw new Error("allocation amount must be a non-zero number");
    }
    amount = f.amount;
  }
  return {
    label: (f.label ?? "").trim(),
    category,
    amount,
    quantity,
    unit: f.unit ?? null,
    cost_basis: cost,
    is_zakatable: f.is_zakatable !== false,
    is_mine: f.is_mine !== false,
    use_live_gold_price: live,
    note: f.note ?? null,
  };
}

async function insertAllocation(assetId: number, f: AllocationFields): Promise<number> {
  const db = await getDb();
  const result = await db.runAsync(
    `INSERT INTO asset_allocations
      (asset_id, label, category, amount, quantity, unit, cost_basis, is_zakatable, is_mine, use_live_gold_price, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    assetId,
    f.label,
    f.category,
    f.amount,
    f.quantity,
    f.unit,
    f.cost_basis,
    f.is_zakatable ? 1 : 0,
    f.is_mine ? 1 : 0,
    f.use_live_gold_price ? 1 : 0,
    f.note,
  );
  return result.lastInsertRowId;
}

// -------------------------------------------------------------------- accounts

export async function createAsset(data: {
  name: string;
  platform?: string | null;
  note?: string | null;
  /** Optional label for the first allocation (e.g. "Bitcoin"). */
  label?: string | null;
  category?: AssetCategory;
  amount?: number | null;
  quantity?: number | null;
  unit?: string | null;
  cost_basis?: number | null;
  is_zakatable?: boolean;
  is_mine?: boolean;
  use_live_gold_price?: boolean;
}): Promise<AssetInterface> {
  if (await shouldUseLocalWrites()) return createAssetLocal(data);
  try {
    return await remote.createAsset(data, goldPricePerGram);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    const created = await createAssetLocal(data);
    await enqueueOp("createAsset", { ...data, localAssetId: created.id });
    return created;
  }
}

async function createAssetLocal(data: Parameters<typeof createAsset>[0]): Promise<AssetInterface> {
  const name = (data.name ?? "").trim();
  if (!name) throw new Error("account name is required");
  const live = data.use_live_gold_price === true;
  const hasAmount = typeof data.amount === "number" && data.amount > 0;
  const hasFirst = hasAmount || (live && !!data.quantity);
  // Validate before inserting anything so a bad first allocation leaves no orphan account.
  const first = hasFirst
    ? validateAllocation({
        label: data.label ?? "",
        category: data.category ?? "CASH",
        amount: data.amount,
        quantity: data.quantity,
        unit: data.unit,
        cost_basis: data.cost_basis,
        is_zakatable: data.is_zakatable,
        is_mine: data.is_mine,
        use_live_gold_price: live,
      })
    : null;
  const legacyCategory = first ? first.category : data.category ? validateCategory(data.category) : "CASH";

  const db = await getDb();
  const result = await db.runAsync(
    "INSERT INTO assets (platform, category, name, note, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
    data.platform ?? null,
    legacyCategory,
    name,
    data.note ?? null,
  );
  const id = result.lastInsertRowId;
  if (first) {
    await insertAllocation(id, first);
    await ensureDefaultAllocation(id);
    await recordEffectiveHistory(id);
  }

  const created = await getAssetById(id);
  if (!created) throw new Error("failed to load created account");
  return created;
}

export async function updateAsset(
  id: number,
  data: { name?: string; platform?: string | null; note?: string | null },
): Promise<AssetInterface> {
  if (!(await shouldUseLocalWrites())) return remote.updateAsset(id, data, goldPricePerGram);
  const existing = await getAssetById(id);
  if (!existing) throw new Error("account not found");

  const set: string[] = [];
  const params: SQLiteBindValue[] = [];
  if (data.name !== undefined) {
    const name = (data.name ?? "").trim();
    if (!name) throw new Error("account name is required");
    set.push("name = ?");
    params.push(name);
  }
  if (data.platform !== undefined) {
    set.push("platform = ?");
    params.push(data.platform);
  }
  if (data.note !== undefined) {
    set.push("note = ?");
    params.push(data.note);
  }
  if (set.length === 0) return existing;

  const db = await getDb();
  await db.runAsync(`UPDATE assets SET ${set.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...params, id);
  return (await getAssetById(id))!;
}

export async function deleteAsset(id: number): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.deleteAsset(id);
  const db = await getDb();
  await db.runAsync("DELETE FROM asset_value_history WHERE asset_id = ?", id);
  // Goal reservations on this account's allocations go with them.
  await db.runAsync(
    "DELETE FROM goal_sources WHERE allocation_id IN (SELECT id FROM asset_allocations WHERE asset_id = ?)",
    id,
  );
  await db.runAsync("DELETE FROM asset_allocations WHERE asset_id = ?", id);
  await db.runAsync("DELETE FROM asset_items WHERE asset_id = ?", id);
  await db.runAsync("DELETE FROM assets WHERE id = ?", id);
}

// ----------------------------------------------------------------- allocations

type AllocationInput = {
  label?: string | null;
  category: AssetCategory;
  amount?: number | null;
  quantity?: number | null;
  unit?: string | null;
  cost_basis?: number | null;
  is_zakatable?: boolean;
  is_mine?: boolean;
  use_live_gold_price?: boolean;
  note?: string | null;
};

async function loadAllocation(id: number): Promise<AssetAllocation | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<AllocationRow>(
    `SELECT ${ALLOCATION_COLUMNS} FROM asset_allocations WHERE id = ?`,
    id,
  );
  return row ? rowToAllocation(row, await goldPricePerGram()) : null;
}

/** Allocations of an account, oldest first. */
export async function getAllocations(assetId: number): Promise<AssetAllocation[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAllocations(assetId, goldPricePerGram);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  return loadAllocations(assetId, await goldPricePerGram());
}

/** Allocations of every ACTIVE account, oldest first, with their account's name/platform. */
export async function getAllAllocations(): Promise<
  (AssetAllocation & { account_name: string; account_platform: string | null })[]
> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAllAllocations(goldPricePerGram);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  const accounts = await db.getAllAsync<{ id: number; name: string; platform: string | null }>(
    "SELECT id, name, platform FROM assets WHERE status = 'ACTIVE'",
  );
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const all = await loadAllocations(undefined, await goldPricePerGram());
  return all
    .filter((a) => byId.has(a.asset_id))
    .map((a) => ({
      ...a,
      account_name: byId.get(a.asset_id)!.name,
      account_platform: byId.get(a.asset_id)!.platform,
    }));
}

export async function addAllocation(data: AllocationInput & { asset_id: number }): Promise<AssetAllocation> {
  if (await shouldUseLocalWrites()) return addAllocationLocal(data);
  try {
    return await remote.addAllocation(data, goldPricePerGram);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    const created = await addAllocationLocal(data);
    await enqueueOp("createAllocation", { ...data, localAllocationId: created.id });
    return created;
  }
}

async function addAllocationLocal(data: AllocationInput & { asset_id: number }): Promise<AssetAllocation> {
  const fields = validateAllocation(data);
  const db = await getDb();
  const account = await db.getFirstAsync<{ id: number }>("SELECT id FROM assets WHERE id = ?", data.asset_id);
  if (!account) throw new Error("account not found");

  const id = await insertAllocation(data.asset_id, fields);
  // An account created without an amount gets its default from its first allocation.
  await ensureDefaultAllocation(data.asset_id);
  await recordEffectiveHistory(data.asset_id);
  return (await loadAllocation(id))!;
}

export async function updateAllocation(
  id: number,
  data: Partial<AllocationInput>,
): Promise<AssetAllocation> {
  if (!(await shouldUseLocalWrites())) return remote.updateAllocation(id, data, goldPricePerGram);
  const db = await getDb();
  const existing = await db.getFirstAsync<AllocationRow>(
    `SELECT ${ALLOCATION_COLUMNS} FROM asset_allocations WHERE id = ?`,
    id,
  );
  if (!existing) throw new Error("allocation not found");

  const pick = <K extends keyof AllocationInput>(key: K, current: AllocationInput[K]): AllocationInput[K] =>
    data[key] !== undefined ? (data[key] as AllocationInput[K]) : current;

  const f = validateAllocation({
    label: pick("label", existing.label),
    category: pick("category", (existing.category ?? "CASH") as AssetCategory),
    amount: pick("amount", existing.amount),
    quantity: pick("quantity", existing.quantity),
    unit: pick("unit", existing.unit),
    cost_basis: pick("cost_basis", existing.cost_basis),
    is_zakatable: pick("is_zakatable", !!existing.is_zakatable),
    is_mine: pick("is_mine", !!existing.is_mine),
    use_live_gold_price: pick("use_live_gold_price", !!existing.use_live_gold_price),
    note: pick("note", existing.note),
  }, data.amount === undefined);
  // Under live gold the stored amount is irrelevant: keep what was there unless explicitly given.
  const amount = f.use_live_gold_price && data.amount === undefined ? existing.amount : f.amount;

  await db.runAsync(
    `UPDATE asset_allocations SET label = ?, category = ?, amount = ?, quantity = ?, unit = ?, cost_basis = ?,
       is_zakatable = ?, is_mine = ?, use_live_gold_price = ?, note = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    f.label,
    f.category,
    amount,
    f.quantity,
    f.unit,
    f.cost_basis,
    f.is_zakatable ? 1 : 0,
    f.is_mine ? 1 : 0,
    f.use_live_gold_price ? 1 : 0,
    f.note,
    id,
  );
  await recordEffectiveHistory(existing.asset_id);
  return (await loadAllocation(id))!;
}

/**
 * Moves an allocation's balance by `delta` (RM, + in / - out) for a linked
 * transaction. Skips allocations valued by live gold price, whose amount is
 * derived, not stored. Unlike updateAllocation this allows reaching zero or
 * below: a balance is whatever the money says. Returns whether it applied.
 */
export async function adjustAllocationBalance(id: number, delta: number): Promise<boolean> {
  if (await shouldUseLocalWrites()) return adjustAllocationBalanceLocal(id, delta);
  return remote.adjustAllocationBalance(id, delta);
}

export async function adjustAllocationBalanceLocal(id: number, delta: number): Promise<boolean> {
  if (!Number.isFinite(delta) || delta === 0) return false;
  const db = await getDb();
  const row = await db.getFirstAsync<{ asset_id: number; use_live_gold_price: number }>(
    "SELECT asset_id, use_live_gold_price FROM asset_allocations WHERE id = ?",
    id,
  );
  if (!row || row.use_live_gold_price) return false;
  await db.runAsync(
    "UPDATE asset_allocations SET amount = ROUND(amount + ?, 2), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    delta,
    id,
  );
  await recordEffectiveHistory(row.asset_id);
  return true;
}

export async function deleteAllocation(id: number): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.deleteAllocation(id);
  const db = await getDb();
  const existing = await db.getFirstAsync<{ asset_id: number }>(
    "SELECT asset_id FROM asset_allocations WHERE id = ?",
    id,
  );
  if (!existing) return;
  await db.runAsync("DELETE FROM goal_sources WHERE allocation_id = ?", id);
  await db.runAsync("DELETE FROM asset_allocations WHERE id = ?", id);
  // Deleting the default line hands the role to the next oldest one.
  await ensureDefaultAllocation(existing.asset_id);
  await recordEffectiveHistory(existing.asset_id);
}

/** Makes this allocation its account's default (payment) line. */
export async function setDefaultAllocation(id: number): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.setDefaultAllocation(id);
  const db = await getDb();
  const row = await db.getFirstAsync<{ asset_id: number }>("SELECT asset_id FROM asset_allocations WHERE id = ?", id);
  if (!row) throw new Error("allocation not found");
  await db.runAsync("UPDATE asset_allocations SET is_default = (id = ?) WHERE asset_id = ?", id, row.asset_id);
}

/** Saves the order of the account cards: `ids` first to last. */
export async function reorderAssets(ids: number[]): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.reorderAssets(ids);
  const db = await getDb();
  for (let i = 0; i < ids.length; i++) {
    await db.runAsync("UPDATE assets SET sort_order = ? WHERE id = ?", i, ids[i]);
  }
}

/**
 * Sets an account's total to `newTotal` without the caller working out the
 * difference: the gap between the new total and what all its lines (held-for-others
 * ones included) add up to now is put on the chosen line. Lines valued by live gold
 * price can't take it, since their value is derived. Returns the change in RM.
 */
export async function setAccountTotal(assetId: number, newTotal: number, targetAllocationId: number): Promise<number> {
  if (!(await shouldUseLocalWrites())) return remote.setAccountTotal(assetId, newTotal, targetAllocationId);
  if (!Number.isFinite(newTotal)) throw new Error("total must be a number");
  const all = await loadAllocations(assetId, await goldPricePerGram());
  const target = all.find((a) => a.id === targetAllocationId);
  if (!target) throw new Error("allocation not found in this account");
  if (target.use_live_gold_price) throw new Error("a live gold line can't take the difference");
  // Everything the account holds, money held for others included.
  const current = all.reduce((s, a) => s + a.amount, 0);
  const delta = Math.round((newTotal - current) * 100) / 100;
  if (delta !== 0) await adjustAllocationBalance(targetAllocationId, delta);
  return delta;
}

/**
 * Moves `amount` RM from one line of an account to another, e.g. from the
 * spending line to savings. Not a transaction: no money enters or leaves the
 * account, so its balance stays the same. Either line may be held for others;
 * neither may be valued by live gold price, and the source can't go below zero.
 */
export async function moveBetweenAllocations(fromId: number, toId: number, amount: number): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.moveBetweenAllocations(fromId, toId, amount);
  const value = Math.round(amount * 100) / 100;
  if (!Number.isFinite(value) || value <= 0) throw new Error("amount must be more than zero");
  if (fromId === toId) throw new Error("pick two different lines");
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: number; asset_id: number; amount: number; is_mine: number; use_live_gold_price: number }>(
    "SELECT id, asset_id, amount, is_mine, use_live_gold_price FROM asset_allocations WHERE id IN (?, ?)",
    fromId,
    toId,
  );
  const from = rows.find((r) => r.id === fromId);
  const to = rows.find((r) => r.id === toId);
  if (!from || !to) throw new Error("allocation not found");
  if (from.asset_id !== to.asset_id) throw new Error("both lines must be in the same account");
  if (from.use_live_gold_price || to.use_live_gold_price) throw new Error("a live gold line can't be moved to or from");
  if (value > Math.round(from.amount * 100) / 100) throw new Error("that's more than the line holds");
  // One statement, so both lines change together or not at all.
  await db.runAsync(
    `UPDATE asset_allocations
       SET amount = ROUND(amount + CASE WHEN id = ? THEN -? ELSE ? END, 2), updated_at = CURRENT_TIMESTAMP
     WHERE id IN (?, ?)`,
    fromId,
    value,
    value,
    fromId,
    toId,
  );
}
