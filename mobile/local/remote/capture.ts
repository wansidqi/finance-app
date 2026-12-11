import type { TransactionInterface } from "@/interface/transaction";
import type { CapturedEvent } from "@/modules/transaction-capture";
import type { AccountCaptureRule, AccountMatch, LinkableAccount } from "../capture-account-service";
import type { CaptureLogEntry } from "../pending-transaction-service";
import { serverGet, serverPost } from "../server-api";
import { toTransaction } from "./transaction";

// Server implementations of the capture services (local/capture-account-service.ts,
// local/pending-transaction-service.ts). Capture is server-only (retirement phase 2b
// chunk 3): the server parses, classifies and records raw alerts itself
// (POST /api/capture/events); these are thin calls to the matching endpoints in
// scriptc-backend/src/features/capture.

export interface CaptureIngestResult {
  status: "unreadable" | "skipped" | "recorded";
  transaction: TransactionInterface | null;
}

/** One raw alert -> the server. The native queue id never leaves the phone. */
export async function ingestEvent(event: Omit<CapturedEvent, "id">): Promise<CaptureIngestResult> {
  const res = await serverPost<{ status: CaptureIngestResult["status"]; transaction: any }>("/api/capture/events", {
    source: event.source,
    app: event.app,
    appLabel: event.appLabel,
    title: event.title,
    text: event.text,
    amount: event.amount ?? null,
    merchant: event.merchant ?? null,
    postedAt: event.postedAt,
  });
  return { status: res.status, transaction: res.transaction ? toTransaction(res.transaction) : null };
}

export async function getLinkableAccounts(): Promise<LinkableAccount[]> {
  return serverGet<LinkableAccount[]>("/api/capture/accounts");
}

export async function getCaptureRulesForAccount(assetId: number): Promise<AccountCaptureRule[]> {
  return serverGet<AccountCaptureRule[]>(`/api/capture/accounts/${assetId}/rules`);
}

export async function suggestAccount(
  sourceApp: string | null,
  hint: string | null,
  sourceLabel: string | null,
): Promise<AccountMatch | null> {
  const res = await serverPost<AccountMatch | null>("/api/capture/suggest", {
    source_app: sourceApp,
    account_hint: hint,
    source_label: sourceLabel,
  });
  return res ?? null;
}

/** The returned full rules list is not needed here; the local fn returns void too. */
export async function learnAccountRule(sourceApp: string, hint: string | null, allocationId: number): Promise<void> {
  await serverPost("/api/capture/rules/learn", {
    source_app: sourceApp,
    account_hint: hint ?? "",
    allocation_id: allocationId,
  });
}

export async function linkWaitingCaptures(): Promise<number> {
  const res = await serverPost<{ linked: number }>("/api/capture/link-waiting", {});
  return Number(res?.linked ?? 0);
}

const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v));

function toCaptureLogEntry(r: any): CaptureLogEntry {
  return {
    id: Number(r.id),
    source: String(r.source),
    source_label: strOrNull(r.source_label),
    type: r.type as CaptureLogEntry["type"],
    amount: Number(r.amount),
    merchant: strOrNull(r.merchant),
    occurred_at: String(r.occurred_at),
    raw_text: strOrNull(r.raw_text),
    source_app: strOrNull(r.source_app),
    account_hint: strOrNull(r.account_hint),
    status: String(r.status),
    transaction_id: numOrNull(r.transaction_id),
    created_at: String(r.created_at),
  };
}

export async function getCapturesAfter(id: number): Promise<CaptureLogEntry[]> {
  const rows = await serverGet<any[]>(`/api/capture/log/after/${id}`);
  return rows.map(toCaptureLogEntry);
}

export async function getLastCaptureId(): Promise<number> {
  const res = await serverGet<{ id: number }>("/api/capture/log/last-id");
  return Number(res?.id ?? 0);
}

export async function pruneCaptureLog(): Promise<void> {
  await serverPost("/api/capture/log/prune", {});
}
