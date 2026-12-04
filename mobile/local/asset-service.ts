import { AssetInterface, BaseAsset } from "@/interface/asset";
import { SQLiteBindValue } from "expo-sqlite";
import { getDb } from "./db";
import { pricePerGram as goldPricePerGram } from "./nisab";

// Ported from backend/internal/assets (Go) — keep in sync if that changes.

interface AssetRow {
  id: number;
  user_id: number | null;
  platform: string | null;
  category: string;
  name: string;
  quantity: number | null;
  price: number | null;
  unit: string | null;
  goal: number | null;
  cost_basis: number | null;
  note: string | null;
  is_calculate: number;
  platform_total: number | null;
  use_live_gold_price: number;
  status: string;
  created_at: string;
  updated_at: string | null;
}

function rowToAsset(row: AssetRow): AssetInterface {
  return {
    id: row.id,
    user_id: row.user_id ?? 0,
    platform: row.platform,
    category: row.category as AssetInterface["category"],
    name: row.name,
    quantity: row.quantity,
    price: row.price,
    unit: row.unit ?? "",
    goal: row.goal,
    cost_basis: row.cost_basis,
    note: row.note,
    is_calculate: !!row.is_calculate,
    platform_total: row.platform_total,
    use_live_gold_price: !!row.use_live_gold_price,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Sums an asset's siblings sharing the same category+platform, excluding
 * itself — used to derive a catch-all entry's price from a target platform
 * total at the moment that total is set, rather than re-deriving it on
 * every read (which let editing an unrelated sibling silently change the
 * catch-all's price, sometimes negative).
 */
async function sumOtherEntries(
  category: string,
  platform: string,
  excludeId: number | null,
): Promise<number> {
  const db = await getDb();
  const rows =
    excludeId != null
      ? await db.getAllAsync<{ price: number | null }>(
          "SELECT price FROM assets WHERE status = 'ACTIVE' AND category = ? AND platform = ? AND id != ?",
          category,
          platform,
          excludeId,
        )
      : await db.getAllAsync<{ price: number | null }>(
          "SELECT price FROM assets WHERE status = 'ACTIVE' AND category = ? AND platform = ?",
          category,
          platform,
        );
  return rows.reduce((sum, r) => sum + (r.price ?? 0), 0);
}

/** Overrides, in place, the price of an asset that opted into live gold pricing. */
function applyLiveGoldPrice(asset: AssetInterface, pricePerGram: number): void {
  if (!asset.use_live_gold_price || asset.quantity == null) return;
  asset.price = asset.quantity * pricePerGram;
}

/** Whether another asset in the same category+platform already tracks that platform's total. */
async function hasPlatformTotal(
  category: string,
  platform: string,
  excludeId: number | null,
): Promise<boolean> {
  const db = await getDb();
  const row = excludeId != null
    ? await db.getFirstAsync<{ count: number }>(
        "SELECT COUNT(*) as count FROM assets WHERE status = 'ACTIVE' AND category = ? AND platform = ? AND platform_total IS NOT NULL AND id != ?",
        category,
        platform,
        excludeId,
      )
    : await db.getFirstAsync<{ count: number }>(
        "SELECT COUNT(*) as count FROM assets WHERE status = 'ACTIVE' AND category = ? AND platform = ? AND platform_total IS NOT NULL",
        category,
        platform,
      );
  return (row?.count ?? 0) > 0;
}

export async function getAllAssets(): Promise<AssetInterface[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<AssetRow>("SELECT * FROM assets WHERE status = 'ACTIVE'");
  const assets = rows.map(rowToAsset);

  const gramPrice = await goldPricePerGram();
  for (const asset of assets) {
    applyLiveGoldPrice(asset, gramPrice);
  }

  return assets;
}

export async function getAssetById(id: number): Promise<AssetInterface | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<AssetRow>("SELECT * FROM assets WHERE id = ?", id);
  if (!row) return null;
  const asset = rowToAsset(row);

  const gramPrice = await goldPricePerGram();
  applyLiveGoldPrice(asset, gramPrice);

  return asset;
}

export async function createAsset(data: Partial<AssetInterface>): Promise<AssetInterface> {
  const category = (data.category ?? "").toString().toUpperCase();

  let price = data.price ?? null;
  if (data.platform_total != null) {
    const platform = data.platform?.trim() ?? "";
    if (!platform) throw new Error("platform is required to set a platform total");
    if (await hasPlatformTotal(category, platform, null)) {
      throw new Error("this platform already has a balance total set on another entry");
    }
    // Derived once, here, from the entries that exist right now — not
    // re-derived on every read, so later edits to those siblings don't
    // retroactively change this entry's price.
    price = data.platform_total - (await sumOtherEntries(category, platform, null));
  }

  const isCalculate = data.is_calculate ?? true;
  const useLiveGoldPrice = data.use_live_gold_price ?? false;

  const db = await getDb();
  const result = await db.runAsync(
    `INSERT INTO assets
      (user_id, platform, category, name, quantity, price, unit, goal, cost_basis, note, is_calculate, platform_total, use_live_gold_price, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
    data.user_id ?? null,
    data.platform ?? null,
    category,
    data.name ?? "",
    data.quantity ?? null,
    price,
    data.unit ?? "",
    data.goal ?? null,
    data.cost_basis ?? null,
    data.note ?? null,
    isCalculate ? 1 : 0,
    data.platform_total ?? null,
    useLiveGoldPrice ? 1 : 0,
  );

  const created = await getAssetById(result.lastInsertRowId);
  if (!created) throw new Error("failed to load created asset");
  return created;
}

export async function updateAsset(
  data: Partial<BaseAsset> & { id: number },
): Promise<AssetInterface | null> {
  const existing = await getAssetById(data.id);
  if (!existing) throw new Error("asset not found");

  const category = data.category !== undefined ? data.category.toUpperCase() : existing.category;
  const platform =
    data.platform !== undefined ? (data.platform ?? "").trim() : (existing.platform ?? "");

  let computedPrice: number | undefined;
  if (data.platform_total != null) {
    if (!platform) throw new Error("platform is required to set a platform total");
    if (await hasPlatformTotal(category, platform, data.id)) {
      throw new Error("this platform already has a balance total set on another entry");
    }
    // Derived once, here, from the entries that exist right now — not
    // re-derived on every read, so later edits to those siblings don't
    // retroactively change this entry's price.
    computedPrice = data.platform_total - (await sumOtherEntries(category, platform, data.id));
  }

  const set: string[] = ["updated_at = CURRENT_TIMESTAMP"];
  const params: SQLiteBindValue[] = [];

  function setField(column: string, value: SQLiteBindValue) {
    set.push(`${column} = ?`);
    params.push(value);
  }

  if (data.platform !== undefined) setField("platform", data.platform);
  if (data.category !== undefined) setField("category", category);
  if (data.goal !== undefined) setField("goal", data.goal);
  if (data.name !== undefined) setField("name", data.name);
  if (data.quantity !== undefined) setField("quantity", data.quantity);
  if (computedPrice !== undefined) {
    setField("price", computedPrice);
  } else if (data.price !== undefined) {
    setField("price", data.price);
  }
  if (data.cost_basis !== undefined) setField("cost_basis", data.cost_basis);
  if (data.note !== undefined) setField("note", data.note);
  if (data.is_calculate !== undefined) setField("is_calculate", data.is_calculate ? 1 : 0);
  if (data.use_live_gold_price !== undefined) {
    setField("use_live_gold_price", data.use_live_gold_price ? 1 : 0);
  }
  if ((data as any).status !== undefined) setField("status", (data as any).status);
  if (data.unit !== undefined) setField("unit", data.unit);

  if (data.clear_platform_total) {
    set.push("platform_total = NULL");
  } else if (data.platform_total !== undefined) {
    setField("platform_total", data.platform_total);
  }

  if (set.length === 1) return null;

  const db = await getDb();
  await db.runAsync(`UPDATE assets SET ${set.join(", ")} WHERE id = ?`, ...params, data.id);

  return getAssetById(data.id);
}

export async function deleteAsset(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM assets WHERE id = ?", id);
}
