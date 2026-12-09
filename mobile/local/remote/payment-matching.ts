import type { TransactionInterface, TransactionType } from "@/interface/transaction";
import { serverGet } from "../server-api";
import { toTransaction } from "./transaction";

// Server-mode implementations of local/payment-matching.ts. The server only matches twins
// inside its own flows (record a repeat, Pay now, capture ingest) and exposes no endpoint for
// it, so the same rules are applied here client-side over the transaction list and the
// capture accounts (GET /api/capture/accounts).

export const MATCH_WINDOW_DAYS = 3;
const WINDOW_MS = MATCH_WINDOW_DAYS * 86_400_000;

async function assetsByLine(): Promise<Map<number, number>> {
  const accounts = await serverGet<{ allocation_id: number; asset_id: number }[]>("/api/capture/accounts");
  return new Map(accounts.map((l) => [Number(l.allocation_id), Number(l.asset_id)]));
}

/** Transactions of this amount within the window, closest first (then by id), that pass `where`. */
async function nearby(
  amount: number,
  around: string,
  where: (t: TransactionInterface) => boolean,
): Promise<TransactionInterface[]> {
  const at = new Date(around).getTime();
  const all = (await serverGet<any[]>("/api/transactions")).map(toTransaction);
  return all
    .filter((t) => Math.abs(t.amount - amount) < 0.005 && Math.abs(new Date(t.occurred_at).getTime() - at) <= WINDOW_MS && where(t))
    .sort(
      (a, b) =>
        Math.abs(new Date(a.occurred_at).getTime() - at) - Math.abs(new Date(b.occurred_at).getTime() - at) || a.id - b.id,
    );
}

export async function findCapturedTwin(planned: {
  type: TransactionType;
  amount: number;
  asset: number | null;
  toAsset?: number | null;
  around: string;
}): Promise<TransactionInterface | null> {
  const lines = await assetsByLine();
  const assetOf = (line: number | null) => (line != null ? (lines.get(line) ?? null) : null);
  const same = (line: number | null, asset: number | null) => line == null || asset == null || assetOf(line) === asset;
  const found = (
    await nearby(planned.amount, planned.around, (t) => t.capture_source != null && t.liability_id == null && t.recurring_id == null)
  ).find((t) => {
    if (planned.type !== "transfer") return t.type === planned.type && same(t.allocation_id, planned.asset);
    if (t.type === "transfer")
      return assetOf(t.allocation_id) === planned.asset && assetOf(t.to_allocation_id) === (planned.toAsset ?? null);
    if (t.type === "expense") return t.allocation_id != null && assetOf(t.allocation_id) === planned.asset;
    return t.allocation_id != null && assetOf(t.allocation_id) === (planned.toAsset ?? null);
  });
  return found ?? null;
}

export async function findPlannedTwin(
  type: "income" | "expense",
  amount: number,
  line: number | null,
  occurredAt: string,
): Promise<TransactionInterface | null> {
  const lines = await assetsByLine();
  const assetOf = (l: number | null) => (l != null ? (lines.get(l) ?? null) : null);
  const asset = assetOf(line);
  const found = (
    await nearby(
      amount,
      occurredAt,
      (t) => (t.liability_id != null || t.recurring_id != null) && (t.type === "transfer" || t.capture_source == null),
    )
  ).find((t) => {
    if (t.type === "transfer") {
      if (asset == null) return false;
      return type === "expense" ? assetOf(t.allocation_id) === asset : assetOf(t.to_allocation_id) === asset;
    }
    if (t.type !== type) return false;
    return t.allocation_id == null || asset == null || assetOf(t.allocation_id) === asset;
  });
  return found ?? null;
}

export async function linkTransaction(_id: number, _link: { liability_id?: number; recurring_id?: number }): Promise<never> {
  throw new Error("linking a transaction to a commitment or repeat is not available in server mode yet");
}

export async function markConfirmedByAlert(
  _id: number,
  _source: string,
  _app: string | null,
  _hint: string | null,
): Promise<never> {
  throw new Error("confirming a payment by an alert is not available in server mode yet");
}
