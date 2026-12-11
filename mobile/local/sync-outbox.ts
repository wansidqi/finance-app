import * as Crypto from "expo-crypto";
import type { ReminderInterface } from "@/interface/reminder";
import { base64ToBytes } from "@/services/base64";
import { getDb } from "./db";
import { isServerMode } from "./data-source";
import { isOfflineError } from "./remote/offline";
import * as remoteTxn from "./remote/transaction";
import * as remoteLiabilities from "./remote/liabilities";
import * as remoteRecurring from "./remote/recurring";
import * as remoteReceipts from "./remote/receipts";
import * as remoteReminders from "./remote/reminders";
import * as remoteVault from "./remote/vault";

/**
 * Offline write queue. A write that cannot reach the server is applied
 * locally for the UI and queued here with a client UUID; on reconnect it is
 * pushed with that UUID, which the server dedups (sync_dedup), so a lost ack
 * never applies twice. Ops are operations, not row snapshots: the server
 * re-applies balance effects itself, in arrival order.
 * Mirror refresh must flush (or be blocked by) this queue — see
 * refreshServerMirror in services/server-export.ts.
 *
 * Ops that create a transaction, reminder, or vault document also carry the
 * local row's id (localTransactionId / localReminderId / localDocumentId).
 * When a create is acked, pending ops behind it are rewritten in their
 * stored payloads to the server id (persistRemap): receipts behind a
 * transaction, reminder edits/deletes behind a reminder create, and vault
 * edits/deletes behind a document create — so they land against the server
 * id even if the flush stopped between the two.
 */

export type OutboxKind =
  | "createTransaction"
  | "payLiability"
  | "recordRepeat"
  | "createReceipt"
  | "createVaultDocument"
  | "createReminder"
  | "updateReminder"
  | "deleteReminder"
  | "updateVaultDocument"
  | "deleteVaultDocument";

export interface PayPayload {
  liabilityId: number;
  amount: number;
  assetId: number | null;
  paidAt?: string;
  /** Local id of the transaction the offline payment made (receipt remap). */
  localTransactionId?: number;
}

export interface RecordRepeatPayload {
  repeatId: number;
  /** Local id of the transaction recording the repeat made (receipt remap). */
  localTransactionId?: number;
}

export interface CreateReceiptPayload {
  transaction_id: number;
  file_name: string;
  mime_type: string;
  /** Base64 bytes read back from the local row. */
  data: string;
}

export interface CreateVaultPayload {
  name: string;
  file_name: string;
  mime_type: string;
  /** Base64 bytes read back from the local row. */
  data: string;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
  /** Local id of the document the offline create made (vault remap). */
  localDocumentId?: number;
}

export interface UpdateReminderPayload {
  reminderId: number;
  data: Partial<ReminderInterface>;
}

export interface DeleteReminderPayload {
  reminderId: number;
}

export interface UpdateVaultPayload {
  documentId: number;
  name: string;
  expiry_date: string | null;
  note: string | null;
  folder: string | null;
  file: { file_name: string; mime_type: string; data: string } | null;
}

export interface DeleteVaultPayload {
  documentId: number;
}

export interface FailedOp {
  id: number;
  client_uuid: string;
  kind: string;
  last_error: string | null;
  attempts: number;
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

/** Dead-lettered ops, oldest first, for the failed-sync section in Settings. */
export async function listFailedOps(): Promise<FailedOp[]> {
  const db = await getDb();
  return db.getAllAsync<FailedOp>(
    "SELECT id, client_uuid, kind, last_error, attempts FROM sync_outbox WHERE status = 'failed' ORDER BY id",
  );
}

/** Moves every failed op back to pending (same client UUID, so server dedup still applies) and flushes. Returns how many ops were acked. */
export async function retryFailedOps(): Promise<number> {
  const db = await getDb();
  await db.runAsync("UPDATE sync_outbox SET status = 'pending', last_error = NULL WHERE status = 'failed'");
  return flushSyncOutbox();
}

/** Drops one queued op for good; its optimistic local row stays until the next mirror pull replaces it. */
export async function discardOp(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM sync_outbox WHERE id = ?", id);
}

let flushing = false;

type OutboxDb = Awaited<ReturnType<typeof getDb>>;

/** One pending op kind whose payload field holds an id a create may remap. */
interface RemapTarget {
  kind: OutboxKind;
  field: string;
}

/**
 * Rewrites still-pending ops behind an acked create to its server id, in the
 * stored payloads as well as this flush's in-memory rows — so a flush that stops
 * after the create (offline again) does not strand dependent ops on the local
 * temp id at the next flush. `targets` says which op kinds carry which id
 * field (receipts' transaction_id, reminder edits' reminderId, …).
 */
async function persistRemap(
  db: OutboxDb,
  rows: OutboxRow[],
  localId: number,
  serverId: number,
  targets: readonly RemapTarget[],
): Promise<void> {
  for (const r of rows) {
    const target = targets.find((t) => t.kind === r.kind);
    if (!target) continue;
    try {
      const p = JSON.parse(r.payload) as Record<string, unknown>;
      if (p[target.field] === localId) {
        p[target.field] = serverId;
        r.payload = JSON.stringify(p);
        await db.runAsync("UPDATE sync_outbox SET payload = ? WHERE id = ?", r.payload, r.id);
      }
    } catch {
      // A corrupt payload dead-letters at its own turn.
    }
  }
}

const TRANSACTION_REMAP_TARGETS: readonly RemapTarget[] = [{ kind: "createReceipt", field: "transaction_id" }];
const REMINDER_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "updateReminder", field: "reminderId" },
  { kind: "deleteReminder", field: "reminderId" },
];
const VAULT_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "updateVaultDocument", field: "documentId" },
  { kind: "deleteVaultDocument", field: "documentId" },
];

/**
 * Pushes pending ops oldest-first. Network failure stops the flush (ops stay
 * pending); a server rejection marks that op failed (dead-letter, kept for
 * inspection) and continues with the rest. Returns how many ops were acked.
 */
export async function flushSyncOutbox(): Promise<number> {
  if (flushing || !isServerMode()) return 0;
  flushing = true;
  let done = 0;
  // Local id -> server id per entity kind, from ops acked in this flush
  // (oldest first, so dependents land after the create they hang on). Kept
  // alongside persistRemap's stored-payload rewrite for same-flush ops.
  const transactionRemap = new Map<number, number>();
  const reminderRemap = new Map<number, number>();
  const vaultRemap = new Map<number, number>();
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<OutboxRow>(
      "SELECT id, client_uuid, kind, payload, status, attempts FROM sync_outbox WHERE status = 'pending' ORDER BY id",
    );
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload) as Record<string, unknown>;
        if (row.kind === "createTransaction") {
          const { localTransactionId, ...createPayload } = payload as Record<string, unknown> & { localTransactionId?: number };
          const created = await remoteTxn.createTransaction({ ...createPayload, client_uuid: row.client_uuid });
          if (typeof localTransactionId === "number") {
            transactionRemap.set(localTransactionId, created.id);
            await persistRemap(db, rows, localTransactionId, created.id, TRANSACTION_REMAP_TARGETS);
          }
        } else if (row.kind === "payLiability") {
          const p = payload as unknown as PayPayload;
          const created = await remoteLiabilities.payLiability(p.liabilityId, {
            amount: p.amount,
            assetId: p.assetId,
            paidAt: p.paidAt,
            client_uuid: row.client_uuid,
          });
          if (typeof p.localTransactionId === "number") {
            transactionRemap.set(p.localTransactionId, created.id);
            await persistRemap(db, rows, p.localTransactionId, created.id, TRANSACTION_REMAP_TARGETS);
          }
        } else if (row.kind === "recordRepeat") {
          const p = payload as unknown as RecordRepeatPayload;
          const created = await remoteRecurring.recordRepeat(p.repeatId, row.client_uuid);
          if (typeof p.localTransactionId === "number") {
            transactionRemap.set(p.localTransactionId, created.id);
            await persistRemap(db, rows, p.localTransactionId, created.id, TRANSACTION_REMAP_TARGETS);
          }
        } else if (row.kind === "createReceipt") {
          const p = payload as unknown as CreateReceiptPayload;
          await remoteReceipts.addReceipt({
            transaction_id: transactionRemap.get(p.transaction_id) ?? p.transaction_id,
            file_name: p.file_name,
            mime_type: p.mime_type,
            bytes: base64ToBytes(p.data),
            client_uuid: row.client_uuid,
          });
        } else if (row.kind === "createVaultDocument") {
          const p = payload as unknown as CreateVaultPayload;
          const created = await remoteVault.addVaultDocument({
            name: p.name,
            file_name: p.file_name,
            mime_type: p.mime_type,
            bytes: base64ToBytes(p.data),
            expiry_date: p.expiry_date ?? null,
            note: p.note ?? null,
            folder: p.folder ?? null,
            client_uuid: row.client_uuid,
          });
          if (typeof p.localDocumentId === "number") {
            vaultRemap.set(p.localDocumentId, created.id);
            await persistRemap(db, rows, p.localDocumentId, created.id, VAULT_REMAP_TARGETS);
          }
        } else if (row.kind === "createReminder") {
          const { localReminderId, ...createPayload } = payload as Record<string, unknown> & { localReminderId?: number };
          const created = await remoteReminders.createReminder({
            ...(createPayload as Partial<ReminderInterface>),
            client_uuid: row.client_uuid,
          });
          if (typeof localReminderId === "number") {
            reminderRemap.set(localReminderId, created.id);
            await persistRemap(db, rows, localReminderId, created.id, REMINDER_REMAP_TARGETS);
          }
        } else if (row.kind === "updateReminder") {
          const p = payload as unknown as UpdateReminderPayload;
          await remoteReminders.updateReminder(reminderRemap.get(p.reminderId) ?? p.reminderId, p.data);
        } else if (row.kind === "deleteReminder") {
          const p = payload as unknown as DeleteReminderPayload;
          await remoteReminders.deleteReminder(reminderRemap.get(p.reminderId) ?? p.reminderId);
        } else if (row.kind === "updateVaultDocument") {
          const p = payload as unknown as UpdateVaultPayload;
          await remoteVault.updateVaultDocument(vaultRemap.get(p.documentId) ?? p.documentId, {
            name: p.name,
            expiry_date: p.expiry_date ?? null,
            note: p.note ?? null,
            folder: p.folder ?? null,
            file: p.file
              ? { file_name: p.file.file_name, mime_type: p.file.mime_type, bytes: base64ToBytes(p.file.data) }
              : null,
          });
        } else if (row.kind === "deleteVaultDocument") {
          const p = payload as unknown as DeleteVaultPayload;
          await remoteVault.deleteVaultDocument(vaultRemap.get(p.documentId) ?? p.documentId);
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
