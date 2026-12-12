import { shape } from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { encryptText } from "../../shared/crypto-box";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readNumber, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { createWithin, removeWithin, updateWithin } from "../reminders/reminders.service";
import { liabilitiesTable } from "./liabilities.model";

// Ported from mobile/local/liability-service.ts. Query-level helpers shared by the public
// service and the settlement module (which must not depend on each other).

const SELECT_LIABILITY =
  "SELECT l.*, r.next_due_date AS reminder_due_date, r.status AS reminder_status FROM liabilities l LEFT JOIN payment_reminders r ON r.id = l.reminder_id AND r.user_id = l.user_id WHERE l.user_id = ?";

function toDto(row: Row): Row {
  shape(liabilitiesTable, row);
  const total = row.total_balance === null ? 0 : (row.total_balance as number);
  const monthly = row.monthly_payment as number;
  row.remaining_month = total !== 0 && monthly !== 0 ? Math.ceil(total / monthly) : 0;
  if (row.name === null) row.name = "";
  return row;
}

/** forUpdate locks the commitment (and its reminder) and reads its latest committed balance. */
export async function loadLiability(q: Q, userId: string, id: number, forUpdate: boolean = false): Promise<Row | null> {
  const rows = (await q(SELECT_LIABILITY + " AND l.id = ? LIMIT 1" + (forUpdate ? " FOR UPDATE" : ""), [userId, id])) as Row[];
  return rows.length > 0 ? toDto(rows[0]) : null;
}

export async function loadLiabilities(q: Q, userId: string, activeOnly: boolean): Promise<Row[]> {
  const rows = (await q(SELECT_LIABILITY + (activeOnly ? " AND l.status = 'ACTIVE'" : "") + " ORDER BY l.id", [userId])) as Row[];
  return rows.map(toDto);
}

function checkDate(v: string): void {
  if (Number.isNaN(new Date(v).getTime())) throw new HttpError(400, "reminder_due_date must be a date");
}

function reminderFor(name: string, due: string): Body {
  return { name: name + " Payment", recurrence: "monthly", next_due_date: due, note: "Liability payment reminder" };
}

/**
 * Applies a partial update inside the caller's transaction. A paid-off (INACTIVE) liability
 * pauses its reminder; reminder_due_date null drops the reminder, a date moves or creates it.
 * Returns false when the liability does not exist.
 */
export async function patchLiability(q: Q, userId: string, id: number, data: Body): Promise<boolean> {
  const existing = await loadLiability(q, userId, id);
  if (existing === null) return false;
  const reminderId = existing.reminder_id as number | null;

  const patch: Body = {};
  const category = readString(data, "category");
  if (category !== undefined) patch.category = category;
  const monthly = readNumber(data, "monthly_payment");
  if (monthly !== undefined) patch.monthly_payment = monthly;
  const name = readString(data, "name");
  if (name !== undefined) patch.name = name;
  const status = readString(data, "status");
  if (status !== undefined && status !== "ACTIVE" && status !== "INACTIVE") throw new HttpError(400, "status must be ACTIVE or INACTIVE");
  if (status !== undefined) patch.status = status;
  const total = readNumber(data, "total_balance");
  if (total !== undefined) patch.total_balance = total;
  const asset = readNumber(data, "pay_from_asset_id");
  if (asset !== undefined) patch.pay_from_asset_id = asset;

  if (status === "INACTIVE" && reminderId !== null) await updateWithin(q, userId, reminderId, { status: "PAUSED" });

  const due = readString(data, "reminder_due_date");
  if (due !== undefined) {
    if (due === null) {
      if (reminderId !== null) await removeWithin(q, userId, reminderId);
      patch.reminder_id = null;
    } else {
      checkDate(due);
      if (reminderId !== null) {
        await updateWithin(q, userId, reminderId, { next_due_date: due, status: "ACTIVE" });
      } else {
        const label = name !== undefined && name !== null ? name : existing.name === "" ? "Liability" : (existing.name as string);
        const made = await createWithin(q, userId, reminderFor(label, due));
        patch.reminder_id = made === null ? null : made.id;
      }
    }
  }

  const keys = Object.keys(patch);
  if (keys.length === 0) return true;
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const k of keys) {
    sets.push("?? = ?");
    params.push(k);
    // This raw UPDATE bypasses crud, so the encrypted column is sealed here.
    const v = patch[k];
    params.push(k === "name" && typeof v === "string" ? encryptText(v) : v);
  }
  params.push(id);
  params.push(userId);
  await q("UPDATE liabilities SET " + sets.join(", ") + " WHERE id = ? AND user_id = ?", params);
  return true;
}
