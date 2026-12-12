export type AssetCategory = "CASH" | "GOLD" | "STOCK" | "CRYPTO";

/**
 * The ACCOUNT view (an `assets` row: a named place like Luno or Maybank).
 * An account has no category/amount of its own: every value comes from its
 * allocations, which each carry their own category.
 */
export interface AssetInterface {
  id: number;
  name: string;
  /** Legacy grouping field; still displayed where set. */
  platform: string | null;
  note: string | null;
  status: "ACTIVE" | "INACTIVE" | string;
  created_at: string;
  updated_at: string | null;
  /** Position of the account's card on Home (user-ordered); null until placed. */
  sort_order: number | null;
  /** Total of is_mine allocations (all categories, live gold applied); 0 if none. */
  price: number;
  allocation_count: number;
  /** Total of allocations with is_mine = false (excluded from net worth and zakat). */
  not_mine_total: number;
  /** Gain % over is_mine allocations with cost_basis > 0; null when no cost is tracked. */
  profit_percent: number | null;
  /** Distinct categories of the account's allocations. */
  categories: AssetCategory[];
}

/** Account-level fields only. */
export interface BaseAsset {
  id: number;
  name: string;
  platform: string | null;
  note: string | null;
}

export interface AssetAllocation {
  id: number;
  asset_id: number;
  /** Free text; may be empty for a single-allocation account (UI falls back to the account name). */
  label: string;
  category: AssetCategory;
  /** Effective value in RM, live gold price applied. */
  amount: number;
  quantity: number | null;
  unit: string | null;
  cost_basis: number | null;
  is_zakatable: boolean;
  is_mine: boolean;
  use_live_gold_price: boolean;
  note: string | null;
  /**
   * The account's default (payment) line: transactions linked to the account
   * add to or take from this allocation. Exactly one per account; the first
   * allocation unless the user picks another.
   */
  is_default: boolean;
  created_at: string;
  /** Last time the value or settings changed; null if never edited. */
  updated_at: string | null;
}
