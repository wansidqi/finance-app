import {
  TAX_RELIEF_CATEGORY_LABELS,
  TaxReliefCapInterface,
  TaxReliefCategoryKey,
  TaxReliefCategorySummary,
} from "@/interface/tax-relief";
import { serverGet, serverPut } from "../server-api";

// Shape of tax-relief-service's ReliefTransactionDetail, redeclared here so this file never
// imports the service that delegates to it.
export interface ReliefTransactionDetail {
  id: number;
  occurred_at: string;
  description: string | null;
  note: string | null;
  amount: number;
  category_key: TaxReliefCategoryKey;
  category_label: string;
  receipt_count: number;
}

function toCap(c: any): TaxReliefCapInterface {
  return {
    assessment_year: Number(c.assessment_year),
    category_key: c.category_key as TaxReliefCategoryKey,
    cap_amount: Number(c.cap_amount),
  };
}

export async function getCapsForYear(year: number): Promise<TaxReliefCapInterface[]> {
  const caps = await serverGet<any[]>(`/api/tax-relief/years/${year}/caps`);
  return caps.map(toCap);
}

export async function updateCap(year: number, categoryKey: TaxReliefCategoryKey, capAmount: number): Promise<void> {
  await serverPut(`/api/tax-relief/years/${year}/caps/${encodeURIComponent(categoryKey)}`, { cap_amount: capAmount });
}

export async function getReliefSummary(year: number): Promise<TaxReliefCategorySummary[]> {
  const rows = await serverGet<any[]>(`/api/tax-relief/years/${year}/summary`);
  return rows.map((r) => ({
    category_key: r.category_key as TaxReliefCategoryKey,
    label: r.label ?? TAX_RELIEF_CATEGORY_LABELS[r.category_key as TaxReliefCategoryKey],
    claimed: Number(r.claimed),
    cap: Number(r.cap),
    remaining: Number(r.remaining),
    over_cap: Boolean(r.over_cap),
  }));
}

export async function getReliefTransactions(year: number): Promise<ReliefTransactionDetail[]> {
  const rows = await serverGet<any[]>(`/api/tax-relief/years/${year}/transactions`);
  return rows.map((r) => ({
    id: Number(r.id),
    occurred_at: r.occurred_at,
    description: r.description ?? null,
    note: r.note ?? null,
    amount: Number(r.amount),
    category_key: r.category_key as TaxReliefCategoryKey,
    category_label: r.category_label ?? TAX_RELIEF_CATEGORY_LABELS[r.category_key as TaxReliefCategoryKey],
    receipt_count: Number(r.receipt_count),
  }));
}
