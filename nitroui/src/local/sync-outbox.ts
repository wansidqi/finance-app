import * as Crypto from "@/platform/crypto";
import type { AssetCategory } from "@/interface/asset";
import type { GoalInput } from "@/interface/goal";
import type { LiabilityInterface } from "@/interface/liability";
import type { ReminderInterface } from "@/interface/reminder";
import { base64ToBytes } from "@/services/base64";
import { getDb } from "./db";
import { getServerSession } from "./server-session";
import { pricePerGram } from "./nisab";
import { isOfflineError } from "./remote/offline";
import * as remoteAsset from "./remote/asset";
import * as remoteTxn from "./remote/transaction";
import * as remoteGoals from "./remote/goals";
import * as remoteLiabilities from "./remote/liabilities";
import * as remoteRecurring from "./remote/recurring";
import * as remoteReceipts from "./remote/receipts";
import * as remoteReminders from "./remote/reminders";
import * as remoteVault from "./remote/vault";
import type { Frequency } from "./recurring-service";

/**
 * Offline write queue. A write that cannot reach the server is applied
 * locally for the UI and queued here with a client UUID; on reconnect it is
 * pushed with that UUID, which the server dedups (sync_dedup), so a lost ack
 * never applies twice. Ops are operations, not row snapshots: the server
 * re-applies balance effects itself, in arrival order.
 * Mirror refresh must flush (or be blocked by) this queue — see
 * refreshServerMirror in services/server-export.ts.
 *
 * Ops that create a transaction, reminder, vault document, account (asset),
 * account line (allocation), liability, goal or repeat also carry the local
 * row's id (localTransactionId / localReminderId / localDocumentId /
 * localAssetId / localAllocationId / localLiabilityId / localGoalId /
 * localRecurringId). When a create is acked, pending ops behind it are
 * rewritten in their stored payloads to the server id (persistRemap):
 * receipts behind a transaction, reminder edits/deletes behind a reminder
 * create, vault edits/deletes behind a document create, allocations and
 * liability pay-from links behind an account create, goal sources behind an
 * allocation create, payments behind a liability create, and repeat
 * recordings behind a repeat create — so they land against the server id
 * even if the flush stopped between the two.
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
  | "deleteVaultDocument"
  | "createAsset"
  | "createAllocation"
  | "createLiability"
  | "createGoal"
  | "createRecurring";

export interface PayPayload {
  liabilityId: number;
  amount: number;
  assetId: number | null;
  paidAt?: string;
  /** Local id of the transaction the offline payment made (receipt remap). */
  localTransactionId?: number;
  /** Device that queued the payment (duplicate soft-flag, Layer 2). */
  device_id?: string | null;
}

export interface RecordRepeatPayload {
  repeatId: number;
  /** Local id of the transaction recording the repeat made (receipt remap). */
  localTransactionId?: number;
  /** Device that queued the recording (duplicate soft-flag, Layer 2). */
  device_id?: string | null;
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

export interface CreateAssetPayload {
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
  /** Local id of the account the offline create made (allocation/liability remap). */
  localAssetId?: number;
}

export interface CreateAllocationPayload {
  asset_id: number;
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
  /** Local id of the line the offline create made (goal-source remap). */
  localAllocationId?: number;
}

export interface CreateLiabilityPayload extends Partial<LiabilityInterface> {
  /** Local id of the liability the offline create made (payment remap). */
  localLiabilityId?: number;
}

export interface CreateGoalPayload extends GoalInput {
  /** Local id of the goal the offline create made (no queued ops depend on it yet). */
  localGoalId?: number;
}

export interface CreateRecurringPayload {
  /** The transaction the repeat was made from; remapped if it was created offline too. */
  transactionId: number;
  frequency: Frequency;
  /** Local id of the repeat the offline create made (recordRepeat remap). */
  localRecurringId?: number;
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
  /** Owning account, stamped at enqueue; NULL on legacy rows queued before stamping existed. */
  user_id: string | null;
}

export async function enqueueOp(kind: OutboxKind, payload: unknown): Promise<string> {
  const uuid = Crypto.randomUUID();
  const db = await getDb();
  // Stamp the owning account: a later account switch must never flush this
  // op into a different account (see flushSyncOutbox and pruneLocalUserData
  // in services/server-export.ts). No session stamps NULL, like legacy rows.
  await db.runAsync(
    "INSERT INTO sync_outbox (client_uuid, kind, payload, user_id) VALUES (?, ?, ?, ?)",
    uuid,
    kind,
    JSON.stringify(payload),
    getServerSession()?.userId ?? null,
  );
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

export interface PendingOp {
  id: number;
  kind: string;
  client_uuid: string;
  created_at: string;
}

/**
 * Ops still waiting to sync (not yet acked, not dead-lettered), oldest first,
 * for the waiting-to-sync section in Settings. Scoped like the flush: only
 * the current account's ops plus legacy NULL-stamped rows. With no session
 * there is no account to attribute rows to, so this returns [].
 */
export async function listPendingOps(): Promise<PendingOp[]> {
  const session = getServerSession();
  if (!session) return [];
  const db = await getDb();
  return db.getAllAsync<PendingOp>(
    "SELECT id, kind, client_uuid, created_at FROM sync_outbox WHERE status = 'pending' AND (user_id IS NULL OR user_id = ?) ORDER BY id",
    session.userId,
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
  /** When the field holds an array of objects (a goal's sources), the id key inside each item. */
  itemField?: string;
}

/**
 * Rewrites still-pending ops behind an acked create to its server id, in the
 * stored payloads as well as this flush's in-memory rows — so a flush that stops
 * after the create (offline again) does not strand dependent ops on the local
 * temp id at the next flush. `targets` says which op kinds carry which id
 * field (receipts' transaction_id, reminder edits' reminderId, allocations'
 * asset_id, goal sources' allocation_id inside `sources`, …).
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
      let changed = false;
      if (target.itemField) {
        const list = p[target.field];
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && typeof item === "object" && (item as Record<string, unknown>)[target.itemField!] === localId) {
              (item as Record<string, unknown>)[target.itemField!] = serverId;
              changed = true;
            }
          }
        }
      } else if (p[target.field] === localId) {
        p[target.field] = serverId;
        changed = true;
      }
      if (changed) {
        r.payload = JSON.stringify(p);
        await db.runAsync("UPDATE sync_outbox SET payload = ? WHERE id = ?", r.payload, r.id);
      }
    } catch {
      // A corrupt payload dead-letters at its own turn.
    }
  }
}

const TRANSACTION_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "createReceipt", field: "transaction_id" },
  { kind: "createRecurring", field: "transactionId" },
];
const REMINDER_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "updateReminder", field: "reminderId" },
  { kind: "deleteReminder", field: "reminderId" },
];
const VAULT_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "updateVaultDocument", field: "documentId" },
  { kind: "deleteVaultDocument", field: "documentId" },
];
const ASSET_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "createAllocation", field: "asset_id" },
  { kind: "createLiability", field: "pay_from_asset_id" },
  { kind: "payLiability", field: "assetId" },
];
// Only explicitly queued createAllocation ops remap: a first line made inside
// an offline createAsset gets its server id from that create, not from an op
// of its own, so goal sources pointing at it are not rewritten (documented gap).
const ALLOCATION_REMAP_TARGETS: readonly RemapTarget[] = [
  { kind: "createGoal", field: "sources", itemField: "allocation_id" },
];
const LIABILITY_REMAP_TARGETS: readonly RemapTarget[] = [{ kind: "payLiability", field: "liabilityId" }];
const RECURRING_REMAP_TARGETS: readonly RemapTarget[] = [{ kind: "recordRepeat", field: "repeatId" }];

/**
 * Pushes pending ops oldest-first. Network failure stops the flush (ops stay
 * pending); a server rejection marks that op failed (dead-letter, kept for
 * inspection) and continues with the rest. Returns how many ops were acked.
 *
 * Account safety: with no session nothing is pushed (a signed-out phone must
 * not write into whoever signs in next). Rows stamped with a different
 * account than the current session are skipped (left pending — an account
 * switch prunes them, services/server-export.ts); legacy NULL-stamped rows
 * flush as they always have.
 */
export async function flushSyncOutbox(): Promise<number> {
  const session = getServerSession();
  if (flushing || !session) return 0;
  flushing = true;
  let done = 0;
  // Local id -> server id per entity kind, from ops acked in this flush
  // (oldest first, so dependents land after the create they hang on). Kept
  // alongside persistRemap's stored-payload rewrite for same-flush ops.
  const transactionRemap = new Map<number, number>();
  const reminderRemap = new Map<number, number>();
  const vaultRemap = new Map<number, number>();
  const assetRemap = new Map<number, number>();
  const allocationRemap = new Map<number, number>();
  const liabilityRemap = new Map<number, number>();
  const recurringRemap = new Map<number, number>();
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<OutboxRow>(
      "SELECT id, client_uuid, kind, payload, status, attempts, user_id FROM sync_outbox WHERE status = 'pending' AND (user_id IS NULL OR user_id = ?) ORDER BY id",
      session.userId,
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
          const created = await remoteLiabilities.payLiability(liabilityRemap.get(p.liabilityId) ?? p.liabilityId, {
            amount: p.amount,
            assetId: p.assetId != null ? (assetRemap.get(p.assetId) ?? p.assetId) : p.assetId,
            paidAt: p.paidAt,
            client_uuid: row.client_uuid,
            device_id: p.device_id ?? undefined,
          });
          if (typeof p.localTransactionId === "number") {
            transactionRemap.set(p.localTransactionId, created.id);
            await persistRemap(db, rows, p.localTransactionId, created.id, TRANSACTION_REMAP_TARGETS);
          }
        } else if (row.kind === "recordRepeat") {
          const p = payload as unknown as RecordRepeatPayload;
          const created = await remoteRecurring.recordRepeat(recurringRemap.get(p.repeatId) ?? p.repeatId, row.client_uuid, p.device_id ?? undefined);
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
        } else if (row.kind === "createAsset") {
          const { localAssetId, ...createPayload } = payload as unknown as CreateAssetPayload;
          const created = await remoteAsset.createAsset({ ...createPayload, client_uuid: row.client_uuid }, pricePerGram);
          if (typeof localAssetId === "number") {
            assetRemap.set(localAssetId, created.id);
            await persistRemap(db, rows, localAssetId, created.id, ASSET_REMAP_TARGETS);
          }
        } else if (row.kind === "createAllocation") {
          const { localAllocationId, ...createPayload } = payload as unknown as CreateAllocationPayload;
          const created = await remoteAsset.addAllocation(
            {
              ...createPayload,
              asset_id: assetRemap.get(createPayload.asset_id) ?? createPayload.asset_id,
              client_uuid: row.client_uuid,
            },
            pricePerGram,
          );
          if (typeof localAllocationId === "number") {
            allocationRemap.set(localAllocationId, created.id);
            await persistRemap(db, rows, localAllocationId, created.id, ALLOCATION_REMAP_TARGETS);
          }
        } else if (row.kind === "createLiability") {
          const { localLiabilityId, ...createPayload } = payload as unknown as CreateLiabilityPayload;
          const payFrom = createPayload.pay_from_asset_id;
          // The server makes the liability's reminder itself from reminder_due_date.
          const created = await remoteLiabilities.createLiability({
            ...createPayload,
            pay_from_asset_id: payFrom != null ? (assetRemap.get(payFrom) ?? payFrom) : payFrom,
            client_uuid: row.client_uuid,
          });
          if (typeof localLiabilityId === "number") {
            liabilityRemap.set(localLiabilityId, created.id);
            await persistRemap(db, rows, localLiabilityId, created.id, LIABILITY_REMAP_TARGETS);
          }
        } else if (row.kind === "createGoal") {
          const { localGoalId: _localGoalId, ...createPayload } = payload as unknown as CreateGoalPayload;
          await remoteGoals.createGoal({
            ...createPayload,
            sources: (createPayload.sources ?? []).map((s) => ({
              ...s,
              allocation_id: allocationRemap.get(s.allocation_id) ?? s.allocation_id,
            })),
            client_uuid: row.client_uuid,
          });
        } else if (row.kind === "createRecurring") {
          const p = payload as unknown as CreateRecurringPayload;
          // The server copies the transaction's lines and links it to the repeat itself.
          const created = await remoteRecurring.repeatTransaction(
            { id: transactionRemap.get(p.transactionId) ?? p.transactionId },
            p.frequency,
            row.client_uuid,
          );
          if (typeof p.localRecurringId === "number") {
            recurringRemap.set(p.localRecurringId, created.id);
            await persistRemap(db, rows, p.localRecurringId, created.id, RECURRING_REMAP_TARGETS);
          }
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
