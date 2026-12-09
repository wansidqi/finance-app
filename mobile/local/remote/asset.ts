import type { AssetAllocation, AssetCategory, AssetInterface } from "@/interface/asset";
import { ServerApiError, serverDelete, serverGet, serverPatch, serverPost, serverPut } from "../server-api";

// Server-mode implementations of local/asset-service.ts. The server's JSON uses the device's
// snake_case columns, but flags are 0/1 numbers, ids/amounts may need coercion, and live-gold
// valuation (quantity x today's gram price) is NOT done by the server, so it is applied here on
// top of the returned rows, exactly as the device does.

/** Lazily resolves today's gold price per gram (only called when a live-gold line exists). */
export type GramPrice = () => Promise<number>;

export interface AssetHistoryEntry {
  id: number;
  asset_id: number;
  quantity: number | null;
  price: number | null;
  recorded_at: string;
}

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

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v));
const flag = (v: unknown): boolean => v === true || v === 1 || v === "1" || v === "true";

async function notFoundToNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) return null;
    throw e;
  }
}

/** Resolves the gram price only when a live-gold line with a quantity needs it. */
async function priceFor(rows: any[], gramPrice: GramPrice): Promise<number> {
  return rows.some((r) => flag(r.use_live_gold_price) && r.quantity != null) ? gramPrice() : 0;
}

function toAllocation(r: any, gram: number): AssetAllocation {
  const live = flag(r.use_live_gold_price);
  const quantity = numOrNull(r.quantity);
  return {
    id: Number(r.id),
    asset_id: Number(r.asset_id),
    label: r.label ?? "",
    category: (r.category ?? "CASH").toUpperCase() as AssetCategory,
    amount: live && quantity != null ? quantity * gram : num(r.amount),
    quantity,
    unit: strOrNull(r.unit),
    cost_basis: numOrNull(r.cost_basis),
    is_zakatable: flag(r.is_zakatable),
    is_mine: flag(r.is_mine),
    use_live_gold_price: live,
    note: strOrNull(r.note),
    is_default: flag(r.is_default),
    created_at: r.created_at,
    updated_at: r.updated_at ?? null,
  };
}

/** Same maths as the device's buildAccount (price, not_mine_total, profit %, categories). */
function buildAccount(row: any, allocations: AssetAllocation[]): AssetInterface {
  const mine = allocations.filter((a) => a.is_mine);
  const costed = mine.filter((a) => (a.cost_basis ?? 0) > 0);
  const cost = costed.reduce((s, a) => s + a.cost_basis!, 0);
  const costedValue = costed.reduce((s, a) => s + a.amount, 0);
  const categories: AssetCategory[] = [];
  for (const a of allocations) if (!categories.includes(a.category)) categories.push(a.category);
  return {
    id: Number(row.id),
    name: row.name,
    platform: strOrNull(row.platform),
    note: strOrNull(row.note),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at ?? null,
    sort_order: numOrNull(row.sort_order),
    price: mine.reduce((s, a) => s + a.amount, 0),
    allocation_count: allocations.length,
    not_mine_total: allocations.filter((a) => !a.is_mine).reduce((s, a) => s + a.amount, 0),
    profit_percent: cost > 0 ? ((costedValue - cost) / cost) * 100 : null,
    categories,
  };
}

export async function getAssetHistory(assetId: number): Promise<AssetHistoryEntry[]> {
  const rows = await serverGet<any[]>(`/api/assets/${assetId}/history`);
  return rows.map((r) => ({
    id: Number(r.id),
    asset_id: Number(r.asset_id),
    quantity: numOrNull(r.quantity),
    price: numOrNull(r.price),
    recorded_at: r.recorded_at,
  }));
}

export async function getAllAssets(gramPrice: GramPrice): Promise<AssetInterface[]> {
  const [accounts, allocs] = await Promise.all([
    serverGet<any[]>("/api/assets"),
    serverGet<any[]>("/api/assets/allocations"),
  ]);
  const gram = await priceFor(allocs, gramPrice);
  const byAccount = new Map<number, AssetAllocation[]>();
  for (const r of allocs) {
    const a = toAllocation(r, gram);
    byAccount.set(a.asset_id, [...(byAccount.get(a.asset_id) ?? []), a]);
  }
  // The device returns accounts in id order (screens sort by sort_order themselves).
  return [...accounts].sort((a, b) => a.id - b.id).map((r) => buildAccount(r, byAccount.get(Number(r.id)) ?? []));
}

export async function getAssetById(id: number, gramPrice: GramPrice): Promise<AssetInterface | null> {
  const row = await notFoundToNull(serverGet<any>(`/api/assets/${id}`));
  if (!row) return null;
  const allocs = await serverGet<any[]>(`/api/assets/${id}/allocations`);
  const gram = await priceFor(allocs, gramPrice);
  return buildAccount(row, allocs.map((r) => toAllocation(r, gram)));
}

export async function createAsset(
  data: {
    name: string;
    platform?: string | null;
    note?: string | null;
    label?: string | null;
    category?: AssetCategory;
    amount?: number | null;
    quantity?: number | null;
    unit?: string | null;
    cost_basis?: number | null;
    is_zakatable?: boolean;
    is_mine?: boolean;
    use_live_gold_price?: boolean;
  },
  gramPrice: GramPrice,
): Promise<AssetInterface> {
  const created = await serverPost<any>("/api/assets", data);
  const account = await getAssetById(Number(created.id), gramPrice);
  if (!account) throw new Error("failed to load created account");
  return account;
}

export async function updateAsset(
  id: number,
  data: { name?: string; platform?: string | null; note?: string | null },
  gramPrice: GramPrice,
): Promise<AssetInterface> {
  await serverPatch(`/api/assets/${id}`, data);
  const account = await getAssetById(id, gramPrice);
  if (!account) throw new Error("account not found");
  return account;
}

export async function deleteAsset(id: number): Promise<void> {
  await serverDelete(`/api/assets/${id}`);
}

export async function getAllocations(assetId: number, gramPrice: GramPrice): Promise<AssetAllocation[]> {
  const rows = await serverGet<any[]>(`/api/assets/${assetId}/allocations`);
  const gram = await priceFor(rows, gramPrice);
  return rows.map((r) => toAllocation(r, gram));
}

export async function getAllAllocations(
  gramPrice: GramPrice,
): Promise<(AssetAllocation & { account_name: string; account_platform: string | null })[]> {
  const rows = await serverGet<any[]>("/api/assets/allocations");
  const gram = await priceFor(rows, gramPrice);
  return rows.map((r) => ({
    ...toAllocation(r, gram),
    account_name: r.account_name,
    account_platform: strOrNull(r.account_platform),
  }));
}

export async function addAllocation(
  data: AllocationInput & { asset_id: number },
  gramPrice: GramPrice,
): Promise<AssetAllocation> {
  const row = await serverPost<any>("/api/assets/allocations", data);
  return toAllocation(row, await priceFor([row], gramPrice));
}

export async function updateAllocation(
  id: number,
  data: Partial<AllocationInput>,
  gramPrice: GramPrice,
): Promise<AssetAllocation> {
  const row = await serverPatch<any>(`/api/assets/allocations/${id}`, data);
  return toAllocation(row, await priceFor([row], gramPrice));
}

/**
 * No server endpoint adjusts a balance on its own (transactions do it atomically). Composed
 * client-side: read the line, then PATCH its amount. Not atomic, and the server refuses an
 * amount of exactly 0 on a PATCH, so a balance that lands on 0 throws.
 */
export async function adjustAllocationBalance(id: number, delta: number): Promise<boolean> {
  if (!Number.isFinite(delta) || delta === 0) return false;
  const all = await serverGet<any[]>("/api/assets/allocations");
  const row = all.find((r) => Number(r.id) === id);
  if (!row || flag(row.use_live_gold_price)) return false;
  const amount = Math.round((num(row.amount) + delta) * 100) / 100;
  await serverPatch(`/api/assets/allocations/${id}`, { amount });
  return true;
}

export async function deleteAllocation(id: number): Promise<void> {
  await serverDelete(`/api/assets/allocations/${id}`);
}

export async function setDefaultAllocation(id: number): Promise<void> {
  await serverPost(`/api/assets/allocations/${id}/default`);
}

export async function reorderAssets(ids: number[]): Promise<void> {
  await serverPut("/api/assets/order", { ids });
}

export async function setAccountTotal(assetId: number, newTotal: number, targetAllocationId: number): Promise<number> {
  if (!Number.isFinite(newTotal)) throw new Error("total must be a number");
  const res = await serverPost<{ delta: number }>(`/api/assets/${assetId}/total`, {
    total: newTotal,
    allocation_id: targetAllocationId,
  });
  return num(res.delta);
}

export async function moveBetweenAllocations(fromId: number, toId: number, amount: number): Promise<void> {
  const value = Math.round(amount * 100) / 100;
  if (!Number.isFinite(value) || value <= 0) throw new Error("amount must be more than zero");
  if (fromId === toId) throw new Error("pick two different lines");
  await serverPost("/api/assets/allocations/move", { from_id: fromId, to_id: toId, amount: value });
}
