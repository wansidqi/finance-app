import { query } from "../../shared/db";
import type { Row } from "../../shared/crud";
import { HttpError } from "../../shared/errors";
import { readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";

// No HTTP types here: services know nothing about requests/responses.
// All queries are scoped by the session userId; a body user/device claim is never trusted
// beyond the deviceId the caller is registering for themselves.
//
// Owner rule: among the user's devices seen within the last 7 days (the `active` flag,
// computed in SQL as last_seen_at >= NOW(3) - INTERVAL 7 DAY), the earliest created_at
// owns reminder notifications; ties go to the smallest deviceId (code-unit order).
// The list is sorted created_at ASC, device_id ASC to match.

export interface DeviceInfo {
  deviceId: string;
  deviceName: string | null;
  createdAt: string;
  lastSeenAt: string;
  isOwner: boolean;
}

export interface DeviceList {
  ownerDeviceId: string | null;
  devices: DeviceInfo[];
}

function parseDeviceId(body: Body): string {
  const v = readString(body, "deviceId");
  if (v === undefined || v === null) throw new HttpError(400, "deviceId is required");
  const deviceId = v.trim();
  if (deviceId.length === 0) throw new HttpError(400, "deviceId is required");
  if (deviceId.length > 64) throw new HttpError(400, "deviceId is too long (max 64)");
  return deviceId;
}

/** Trimmed name, or null when absent/empty (meaning: do not change an existing name). */
function parseDeviceName(body: Body): string | null {
  const v = readString(body, "deviceName");
  if (v === undefined || v === null) return null;
  const name = v.trim();
  if (name.length > 255) throw new HttpError(400, "deviceName is too long (max 255)");
  return name === "" ? null : name;
}

/** 'YYYY-MM-DD HH:MM:SS.mmm' -> 'YYYY-MM-DDTHH:MM:SS.mmmZ' (same edge conversion as crud.ts). */
function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v !== "string") return String(v ?? "");
  if (v.includes("T")) return v;
  const [date, rest] = v.split(" ");
  if (rest === undefined) return v;
  const [time, frac] = rest.split(".");
  const ms = frac === undefined ? "000" : (frac + "000").slice(0, 3);
  return date + "T" + time + "." + ms + "Z";
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export async function listDevices(userId: string): Promise<DeviceList> {
  const rows = (await query(
    "SELECT device_id, device_name, created_at, last_seen_at, " +
      "(last_seen_at >= NOW(3) - INTERVAL 7 DAY) AS active " +
      "FROM user_devices WHERE user_id = ? ORDER BY created_at ASC, device_id ASC",
    [userId],
  )) as Row[];

  // Re-sort in JS so the device_id tiebreak is plain lexicographic (code-unit) order,
  // independent of the column collation; created_at strings sort chronologically.
  rows.sort((a, b) => cmp(String(a.created_at), String(b.created_at)) || cmp(String(a.device_id), String(b.device_id)));

  // Rows are in owner order (earliest created first), so the first active row is the owner.
  let ownerDeviceId: string | null = null;
  for (const r of rows) {
    if (Number(r.active) === 1) {
      ownerDeviceId = String(r.device_id);
      break;
    }
  }

  return {
    ownerDeviceId,
    devices: rows.map((r) => {
      const deviceId = String(r.device_id);
      return {
        deviceId,
        deviceName: r.device_name === null || r.device_name === undefined ? null : String(r.device_name),
        createdAt: toIso(r.created_at),
        lastSeenAt: toIso(r.last_seen_at),
        isOwner: ownerDeviceId !== null && deviceId === ownerDeviceId,
      };
    }),
  };
}

/** Upserts the caller's device (touching last_seen_at), then returns the device list. */
export async function registerDevice(userId: string, body: Body): Promise<DeviceList> {
  const deviceId = parseDeviceId(body);
  const deviceName = parseDeviceName(body);
  // On duplicate (user, device): keep the stored name unless a non-empty one was sent
  // (COALESCE keeps the old value when the new one is NULL); always touch last_seen_at.
  await query(
    "INSERT INTO user_devices (user_id, device_id, device_name, last_seen_at) VALUES (?, ?, ?, NOW(3)) " +
      "ON DUPLICATE KEY UPDATE device_name = COALESCE(VALUES(device_name), device_name), last_seen_at = NOW(3)",
    [userId, deviceId, deviceName],
  );
  return listDevices(userId);
}

/** Removes the caller's own device row. Idempotent: unknown devices are not an error. */
export async function unregisterDevice(userId: string, body: Body): Promise<{ removed: boolean }> {
  const deviceId = parseDeviceId(body);
  const r = (await query("DELETE FROM user_devices WHERE user_id = ? AND device_id = ?", [userId, deviceId])) as { affectedRows: number };
  return { removed: r.affectedRows > 0 };
}
