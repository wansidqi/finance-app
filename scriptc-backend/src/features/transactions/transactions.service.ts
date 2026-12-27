import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readInt, readNumber, readString, round2 } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { adjustAllocationBalance } from "../assets/assets.service";
import { linkTransaction, markConfirmedByAlert } from "../capture/capture.matching";
import { resettleLiability, unsettleLiability } from "../liabilities/liabilities.settlement";
import { transactionsTable } from "./transactions.model";

// Ported from mobile/local/transaction-service.ts.
// A transaction moves money on one or two allocation lines. Each side remembers exactly
// what it applied (applied_delta / to_applied_delta) so an edit or delete reverses it
// precisely, even if the line was deleted or the amount edited since.
//
// A payment counted toward a commitment (liability_id) follows its transaction: a new amount
// re-applies it, it stops being one if it is no longer an expense, and deleting it gives the
// payment back. Clients cannot set liability_id / recurring_id / capture_* here: Pay now
// (liabilities.service) sets the first, recording a repeat (recurring.service) the second and
// recording a captured payment (capture.recorder) the capture_* columns. The app, when it
// records such a payment itself, passes liability_id / recurring_id / capture_* on create (each
// checked to belong to the user), or ties an existing one with link() / confirmByAlert().

const TYPES = ["income", "expense", "transfer"];

interface Fields {
  type: string;
  amount: number;
  occurred_at?: string;
  description: string | null;
  note: string | null;
  tax_relief_category: string | null;
  assessment_year: number | null;
  category: string | null;
  allocation_id: number | null;
  to_allocation_id: number | null;
}

/** Income brings money in; expenses and a transfer's From line take it out. */
function balanceDelta(type: string, amount: number): number {
  return type === "income" ? amount : -amount;
}

type Side = "from" | "to";

function sideDelta(side: Side, type: string, amount: number): number {
  return side === "from" ? balanceDelta(type, amount) : amount;
}

/** Income and expenses carry a category; a transfer stores NULL. */
function categoryFor(f: Fields): string | null {
  return f.type === "transfer" ? null : f.category;
}

function toLineFor(f: Fields): number | null {
  return f.type === "transfer" ? f.to_allocation_id : null;
}

function validate(f: Fields): void {
  if (!TYPES.includes(f.type)) throw new HttpError(400, "type must be income, expense or transfer");
  if (!(f.amount > 0)) throw new HttpError(400, "amount must be greater than zero");
  if (f.type === "transfer" && f.allocation_id !== null && f.allocation_id === toLineFor(f)) {
    throw new HttpError(400, "A transfer needs two different lines.");
  }
}

/** Moves one side from what was applied before to what it should be now. */
async function settleSide(
  q: Q,
  userId: string,
  id: number,
  side: Side,
  before: { line: number | null; applied: number | null },
  now: { line: number | null; delta: number },
): Promise<void> {
  const oldLine = before.applied !== null ? before.line : null;
  const oldDelta = before.applied === null ? 0 : before.applied;
  let applied: number | null;
  if (oldLine !== null && oldLine === now.line) {
    const diff = round2(now.delta - oldDelta);
    // Line deleted since: nothing is applied anywhere any more.
    const stillThere = diff === 0 || (await adjustAllocationBalance(q, userId, now.line, diff));
    applied = stillThere ? now.delta : null;
  } else {
    if (oldLine !== null) await adjustAllocationBalance(q, userId, oldLine, -oldDelta);
    applied = now.line !== null && (await adjustAllocationBalance(q, userId, now.line, now.delta)) ? now.delta : null;
  }
  const column = side === "from" ? "applied_delta" : "to_applied_delta";
  await q("UPDATE transactions SET ?? = ? WHERE id = ? AND user_id = ?", [column, applied, id, userId]);
}

/** A key present in the body (even null) wins; an absent key keeps the current value. */
function keepString(v: string | null | undefined, current: string | null): string | null {
  return v !== undefined ? v : current;
}

function keepNumber(v: number | null | undefined, current: number | null): number | null {
  return v !== undefined ? v : current;
}

function readFields(d: Body, base: Fields | null): Fields {
  const b: Fields = base === null
    ? { type: "", amount: 0, description: null, note: null, tax_relief_category: null, assessment_year: null, category: null, allocation_id: null, to_allocation_id: null }
    : base;
  const type = readString(d, "type");
  const amount = readNumber(d, "amount");
  const occurred = readString(d, "occurred_at");
  return {
    type: type !== undefined && type !== null ? type : b.type,
    amount: amount !== undefined && amount !== null ? amount : b.amount,
    occurred_at: occurred !== undefined && occurred !== null ? occurred : base === null ? undefined : base.occurred_at,
    description: keepString(readString(d, "description"), b.description),
    note: keepString(readString(d, "note"), b.note),
    tax_relief_category: keepString(readString(d, "tax_relief_category"), b.tax_relief_category),
    assessment_year: keepNumber(readInt(d, "assessment_year"), b.assessment_year),
    category: keepString(readString(d, "category"), b.category),
    allocation_id: keepNumber(readInt(d, "allocation_id"), b.allocation_id),
    to_allocation_id: keepNumber(readInt(d, "to_allocation_id"), b.to_allocation_id),
  };
}

function toBase(row: Row): Fields {
  return {
    type: row.type as string,
    amount: row.amount as number,
    occurred_at: row.occurred_at as string,
    description: row.description as string | null,
    note: row.note as string | null,
    tax_relief_category: row.tax_relief_category as string | null,
    assessment_year: row.assessment_year as number | null,
    category: row.category as string | null,
    allocation_id: row.allocation_id as number | null,
    to_allocation_id: row.to_allocation_id as number | null,
  };
}

/** Newest day first, then most recently added first within the day (time of day ignored). */
export function list(userId: string): Promise<Row[]> {
  return crud.list(transactionsTable, userId, "DATE(occurred_at) DESC, id DESC");
}

/** Recent transactions touching any allocation of one account (Home's account activity). */
export async function listRecent(userId: string, assetId: number, limit: number): Promise<Row[]> {
  const rows = (await query(
    `SELECT t.* FROM transactions t
     WHERE t.user_id = ?
       AND (
         t.allocation_id IN (SELECT a.id FROM asset_allocations a WHERE a.asset_id = ? AND a.user_id = ?)
         OR t.to_allocation_id IN (SELECT a.id FROM asset_allocations a WHERE a.asset_id = ? AND a.user_id = ?)
       )
     ORDER BY DATE(t.occurred_at) DESC, t.id DESC
     LIMIT ${Math.max(1, Math.min(200, Math.floor(limit)))}`,
    [userId, assetId, userId, assetId, userId],
  )) as Row[];
  return rows.map((r) => crud.shape(transactionsTable, r));
}

export function getById(userId: string, id: number): Promise<Row | null> {
  return crud.getById(transactionsTable, userId, id);
}

/**
 * The device a create came from (the duplicate soft-flag below); like
 * client_uuid it is trimmed and at most 64 chars. Absent or blank is null.
 */
export function readDeviceId(data: Body): string | null {
  const read = readString(data, "device_id");
  if (typeof read !== "string") return null;
  const deviceId = read.trim();
  if (deviceId === "") return null;
  if (deviceId.length > 64) throw new HttpError(400, "device_id is too long (max 64)");
  return deviceId;
}

/** Inserts inside a caller's transaction; liabilityId is set only by Pay now, recurringId only by recording a repeat. Returns the new id. */
export async function createWithin(q: Q, userId: string, data: Body, liabilityId: number | null, recurringId: number | null, capture: Body | null = null): Promise<number> {
  const f = readFields(data, null);
  validate(f);
  const deviceId = readDeviceId(data);
  const stored: Body = {
    type: f.type,
    amount: f.amount,
    description: f.description,
    note: f.note,
    tax_relief_category: f.tax_relief_category,
    assessment_year: f.assessment_year,
    category: categoryFor(f),
    allocation_id: f.allocation_id,
    to_allocation_id: toLineFor(f),
    origin_device_id: deviceId,
  };
  if (f.occurred_at !== undefined) stored.occurred_at = f.occurred_at;
  if (liabilityId !== null) stored.liability_id = liabilityId;
  if (recurringId !== null) stored.recurring_id = recurringId;
  if (capture !== null) {
    stored.capture_source = capture.capture_source;
    stored.capture_app = capture.capture_app;
    stored.capture_hint = capture.capture_hint;
  }
  const row = await crud.create(transactionsTable, userId, stored, q);
  const newId = row === null ? 0 : (row.id as number);
  const none = { line: null, applied: null };
  await settleSide(q, userId, newId, "from", none, { line: f.allocation_id, delta: sideDelta("from", f.type, f.amount) });
  await settleSide(q, userId, newId, "to", none, { line: toLineFor(f), delta: sideDelta("to", f.type, f.amount) });
  if (deviceId !== null) {
    // Layer 2 soft-flag: a sibling from another device with the same amount and
    // line recorded within the hour is likely the same payment entered twice
    // (impatient re-entry on a second phone). Flag the new row only; the
    // create itself is never rejected. `createWithin` is the one insert path
    // every flow (direct create, Pay now, recording a repeat) passes through;
    // the captured-twin paths adopt an existing row instead of inserting, so
    // they are not flagged.
    const siblings = (await q(
      `SELECT t.id FROM transactions t JOIN transactions n ON n.id = ? AND n.user_id = t.user_id
       WHERE t.user_id = ? AND t.id != n.id
         AND ABS(t.amount - n.amount) < 0.005
         AND t.allocation_id <=> n.allocation_id
         AND t.origin_device_id IS NOT NULL AND t.origin_device_id != n.origin_device_id
         AND ABS(TIMESTAMPDIFF(SECOND, t.created_at, n.created_at)) <= 3600
       LIMIT 1`,
      [newId, userId],
    )) as Row[];
    if (siblings.length > 0) {
      await q("UPDATE transactions SET attention = 'possible_duplicate' WHERE id = ? AND user_id = ?", [newId, userId]);
    }
  }
  return newId;
}

async function mustOwn(q: Q, userId: string, table: string, id: number, what: string): Promise<void> {
  const found = (await q("SELECT id FROM ?? WHERE id = ? AND user_id = ? LIMIT 1", [table, id, userId])) as Row[];
  if (found.length === 0) throw new HttpError(404, what + " not found");
}

/** Optional ties on create: a commitment or repeat this pays, or the alert that captured it. */
export async function create(userId: string, data: Body): Promise<Row | null> {
  const liabilityId = readInt(data, "liability_id");
  const recurringId = readInt(data, "recurring_id");
  const source = readString(data, "capture_source");
  const app = readString(data, "capture_app");
  const hint = readString(data, "capture_hint");
  // Offline outbox retry: a client_uuid already applied returns the existing row
  // (sync_dedup, written in this same transaction), so a lost ack never double-applies.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  readDeviceId(data); // validated here too, so a bad id is a 400 even on a deduped retry
  const captured = (source !== undefined && source !== null) || (app !== undefined && app !== null) || (hint !== undefined && hint !== null);
  const id = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    if (liabilityId !== undefined && liabilityId !== null) await mustOwn(q, userId, "liabilities", liabilityId, "commitment");
    if (recurringId !== undefined && recurringId !== null) await mustOwn(q, userId, "recurring_transactions", recurringId, "repeat");
    const capture: Body | null = captured
      ? { capture_source: source === undefined ? null : source, capture_app: app === undefined ? null : app, capture_hint: hint === undefined ? null : hint }
      : null;
    const newId = await createWithin(q, userId, data, liabilityId === undefined ? null : liabilityId, recurringId === undefined ? null : recurringId, capture);
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'transaction', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return getById(userId, id);
}

/** Ties an existing transaction to a commitment and/or repeat (no balance or payment change; Pay now / match do those). */
export async function link(userId: string, id: number, data: Body): Promise<Row | null> {
  const liabilityId = readInt(data, "liability_id");
  const recurringId = readInt(data, "recurring_id");
  if ((liabilityId === undefined || liabilityId === null) && (recurringId === undefined || recurringId === null)) {
    throw new HttpError(400, "liability_id or recurring_id is required");
  }
  await transaction(async (q) => {
    await mustOwn(q, userId, "transactions", id, "transaction");
    if (liabilityId !== undefined && liabilityId !== null) await mustOwn(q, userId, "liabilities", liabilityId, "commitment");
    if (recurringId !== undefined && recurringId !== null) await mustOwn(q, userId, "recurring_transactions", recurringId, "repeat");
    await linkTransaction(q, userId, id, { liability_id: liabilityId === undefined ? null : liabilityId, recurring_id: recurringId === undefined ? null : recurringId });
  });
  return getById(userId, id);
}

/**
 * The user kept this row as-is: clears a possible-duplicate soft-flag, and
 * only that flag — other attention values (e.g. a captured payment still
 * waiting for an account) are left for their own flows. Null when not owned.
 */
export async function acknowledge(userId: string, id: number): Promise<Row | null> {
  const existing = await getById(userId, id);
  if (existing === null) return null;
  if (existing.attention === "possible_duplicate") {
    await query("UPDATE transactions SET attention = NULL WHERE id = ? AND user_id = ? AND attention = 'possible_duplicate'", [id, userId]);
  }
  return getById(userId, id);
}

/** Notes that an alert confirmed this hand-recorded payment. Fields already set are kept. */
export async function confirmByAlert(userId: string, id: number, data: Body): Promise<Row | null> {
  const source = readString(data, "source");
  if (source === undefined || source === null || source.trim() === "") throw new HttpError(400, "source is required");
  const app = readString(data, "app");
  const hint = readString(data, "hint");
  if ((await getById(userId, id)) === null) throw new HttpError(404, "transaction not found");
  await markConfirmedByAlert(userId, id, source, app === undefined ? null : app, hint === undefined ? null : hint);
  return getById(userId, id);
}

/** Edits inside a caller's transaction. Returns false when the transaction does not exist. */
export async function updateWithin(q: Q, userId: string, id: number, data: Body): Promise<boolean> {
  // Locked: two phones editing the same transaction take turns, so each undoes what the other applied.
  const existing = await crud.getById(transactionsTable, userId, id, q, true);
  if (existing === null) return false;
  const merged = readFields(data, toBase(existing));
  validate(merged);
  {
    await crud.update(transactionsTable, userId, id, {
      type: merged.type,
      amount: merged.amount,
      occurred_at: merged.occurred_at,
      description: merged.description,
      note: merged.note,
      tax_relief_category: merged.tax_relief_category,
      assessment_year: merged.assessment_year,
      category: categoryFor(merged),
      allocation_id: merged.allocation_id,
      to_allocation_id: toLineFor(merged),
      // A captured payment waiting for an account stops waiting once it is edited.
      attention: null,
    }, q);
    // Re-apply the balance effect on each side: undo what was applied, apply what it is now.
    await settleSide(q, userId, id, "from",
      { line: existing.allocation_id as number | null, applied: existing.applied_delta as number | null },
      { line: merged.allocation_id, delta: sideDelta("from", merged.type, merged.amount) });
    await settleSide(q, userId, id, "to",
      { line: existing.to_allocation_id as number | null, applied: existing.to_applied_delta as number | null },
      { line: toLineFor(merged), delta: sideDelta("to", merged.type, merged.amount) });
    // A payment counted toward a commitment follows the transaction.
    if (existing.liability_id !== null) {
      if (merged.type !== "expense") {
        await unsettleLiability(q, userId, id);
        await q("UPDATE transactions SET liability_id = NULL WHERE id = ? AND user_id = ?", [id, userId]);
      } else if (merged.amount !== (existing.amount as number)) {
        await resettleLiability(q, userId, id, merged.amount, merged.occurred_at === undefined ? (existing.occurred_at as string) : merged.occurred_at);
      }
    }
  }
  return true;
}

export async function update(userId: string, id: number, data: Body): Promise<Row | null> {
  const found = (await transaction(async (q) => updateWithin(q, userId, id, data))) as boolean;
  return found ? getById(userId, id) : null;
}

export async function remove(userId: string, id: number): Promise<void> {
  await transaction(async (q) => {
    // Read under the lock: a second delete of the same transaction finds it gone and gives nothing back twice.
    const existing = await crud.getById(transactionsTable, userId, id, q, true);
    if (existing === null) return;
    if (existing.liability_id !== null) await unsettleLiability(q, userId, id);
    await q("DELETE FROM transactions WHERE id = ? AND user_id = ?", [id, userId]);
    if (existing.allocation_id !== null && existing.applied_delta !== null) {
      await adjustAllocationBalance(q, userId, existing.allocation_id as number, -(existing.applied_delta as number));
    }
    if (existing.to_allocation_id !== null && existing.to_applied_delta !== null) {
      await adjustAllocationBalance(q, userId, existing.to_allocation_id as number, -(existing.to_applied_delta as number));
    }
    await q("DELETE FROM receipt_attachments WHERE transaction_id = ? AND user_id = ?", [id, userId]);
  });
}
