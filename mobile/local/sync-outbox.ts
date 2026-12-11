import * as Crypto from "expo-crypto";
import { getDb } from "./db";
import { isServerMode } from "./data-source";
import { isOfflineError } from "./remote/offline";
import * as remoteTxn from "./remote/transaction";
import * as remoteLiabilities from "./remote/liabilities";

/**
 * Offline write queue (phase B1: creates only). A write that cannot reach the
 * server is applied locally for the UI and queued here with a client UUID;
 * on reconnect it is pushed with that UUID, which the server dedups
 * (sync_dedup), so a lost ack never applies twice. Ops are operations, not row
 * snapshots: the server re-applies balance effects itself, in arrival order.
 * Mirror refresh must flush (or be blocked by) this queue — see
 * refreshServerMirror in services/server-export.ts.
 */

export type OutboxKind = "createTransaction" | "payLiability";

export interface PayPayload {
  liabilityId: number;
  amount: number;
  assetId: number | null;
  paidAt?: string;
}

interface OutboxRow {
  id: number;
  client_uuid: string;
  kind: string;
  payload: string;
  status: string;
  attempts: number;
}

export async function enqueueOp(kind: OutboxKind, payload: unknown): Promise<string> {
  const uuid = Crypto.randomUUID();
  const db = await getDb();
  await db.runAsync("INSERT INTO sync_outbox (client_uuid, kind, payload) VALUES (?, ?, ?)", uuid, kind, JSON.stringify(payload));
  return uuid;
}

export async function pendingOutboxCount(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM sync_outbox WHERE status = 'pending'");
  return row?.n ?? 0;
}

let flushing = false;

/**
 * Pushes pending ops oldest-first. Network failure stops the flush (ops stay
 * pending); a server rejection marks that op failed (dead-letter, kept for
 * inspection) and continues with the rest. Returns how many ops were acked.
 */
export async function flushSyncOutbox(): Promise<number> {
  if (flushing || !isServerMode()) return 0;
  flushing = true;
  let done = 0;
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<OutboxRow>(
      "SELECT id, client_uuid, kind, payload, status, attempts FROM sync_outbox WHERE status = 'pending' ORDER BY id",
    );
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload) as Record<string, unknown>;
        if (row.kind === "createTransaction") {
          await remoteTxn.createTransaction({ ...payload, client_uuid: row.client_uuid });
        } else if (row.kind === "payLiability") {
          const p = payload as unknown as PayPayload;
          await remoteLiabilities.payLiability(p.liabilityId, {
            amount: p.amount,
            assetId: p.assetId,
            paidAt: p.paidAt,
            client_uuid: row.client_uuid,
          });
        } else {
          throw new Error("unknown outbox kind " + row.kind);
        }
        await db.runAsync("DELETE FROM sync_outbox WHERE id = ?", row.id);
        done++;
      } catch (err) {
        if (isOfflineError(err)) break;
        await db.runAsync(
          "UPDATE sync_outbox SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?",
          err instanceof Error ? err.message : String(err),
          row.id,
        );
      }
    }
    return done;
  } finally {
    flushing = false;
  }
}
