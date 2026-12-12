import * as SecureStore from "expo-secure-store";
import { getDeviceName, getOrCreateDeviceId } from "@/local/device-identity";
import { serverPost } from "@/local/server-api";
import { getServerSession } from "@/local/server-session";

/**
 * Cross-device reminder-notification ownership: this phone registers itself
 * with the server (`POST /api/devices/register`), the server elects the
 * owner device (oldest device seen within 7 days), and payment-reminder
 * scheduling is gated to that owner (services/reminder-notifications.ts) so
 * a user's phones don't all fire the same reminder. The last-known election
 * is cached in secure storage so the gate works offline; a manual
 * Auto/On/Off override on this phone wins over the election.
 *
 * Server contract:
 * - POST /api/devices/register {deviceId, deviceName?} (Bearer)
 *     -> {ownerDeviceId: string|null, devices: [{deviceId, deviceName, createdAt, lastSeenAt, isOwner}]}
 * - GET  /api/devices -> same shape
 * - POST /api/devices/unregister {deviceId} (Bearer) -> {removed: boolean}
 */

export interface RegisteredDevice {
  deviceId: string;
  deviceName: string | null;
  createdAt: string;
  lastSeenAt: string;
  isOwner: boolean;
}

export interface OwnershipCache {
  ownerDeviceId: string | null;
  devices: RegisteredDevice[];
  at: number;
}

export type NotifyOverride = "auto" | "on" | "off";

const OWNERSHIP_CACHE_KEY = "notification_ownership_cache";
const OVERRIDE_KEY = "reminder_notify_override";

function normalizeDevices(raw: unknown): RegisteredDevice[] {
  if (!Array.isArray(raw)) return [];
  const devices: RegisteredDevice[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const d = entry as Record<string, unknown>;
    if (typeof d.deviceId !== "string" || d.deviceId === "") continue;
    devices.push({
      deviceId: d.deviceId,
      deviceName: typeof d.deviceName === "string" ? d.deviceName : null,
      createdAt: typeof d.createdAt === "string" ? d.createdAt : "",
      lastSeenAt: typeof d.lastSeenAt === "string" ? d.lastSeenAt : "",
      isOwner: d.isOwner === true,
    });
  }
  return devices;
}

/** Normalizes a wire/cache ownership payload; null when it carries no usable owner field. */
function parseOwnership(raw: unknown): OwnershipCache | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!(typeof r.ownerDeviceId === "string" || r.ownerDeviceId === null)) return null;
  return {
    ownerDeviceId: r.ownerDeviceId,
    devices: normalizeDevices(r.devices),
    at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : Date.now(),
  };
}

/** Last-known server election from secure storage; null when never registered or unreadable. */
export async function getCachedOwnership(): Promise<OwnershipCache | null> {
  try {
    const raw = await SecureStore.getItemAsync(OWNERSHIP_CACHE_KEY);
    if (!raw) return null;
    return parseOwnership(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

async function cacheOwnership(cache: OwnershipCache): Promise<void> {
  try {
    await SecureStore.setItemAsync(OWNERSHIP_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // A failed cache write only means the next gate falls back to the
    // no-cache default (notify) until a later registration lands.
  }
}

/**
 * Pure scheduling predicate, exported for tests: an explicit On/Off always
 * wins; Auto follows the cached election, and with no election known yet
 * (never registered / server never answered) this device notifies — the
 * pre-registration behavior, so reminders are never silently dropped just
 * because the election is unknown.
 */
export function shouldNotifyOnThisDevice(args: {
  override: NotifyOverride;
  myDeviceId: string;
  cachedOwnerId: string | null | undefined;
}): boolean {
  if (args.override === "on") return true;
  if (args.override === "off") return false;
  return args.cachedOwnerId ? args.cachedOwnerId === args.myDeviceId : true;
}

/**
 * Registers this device with the server and caches the election. No session
 * -> null (no-op, no request). Never throws to the caller: kicks call this
 * fire-and-forget alongside the mirror refresh, and a failed registration
 * returns the last-known cache (or null) so the gate keeps working offline.
 */
export async function registerThisDevice(): Promise<OwnershipCache | null> {
  if (!getServerSession()) return null;
  try {
    const deviceId = await getOrCreateDeviceId();
    const resp = await serverPost<{ ownerDeviceId: string | null; devices: RegisteredDevice[] }>(
      "/api/devices/register",
      { deviceId, deviceName: getDeviceName() },
    );
    const parsed = parseOwnership(resp);
    if (!parsed) return getCachedOwnership().catch(() => null);
    const cache: OwnershipCache = { ...parsed, at: Date.now() };
    await cacheOwnership(cache);
    return cache;
  } catch {
    return getCachedOwnership().catch(() => null);
  }
}

/**
 * Tells the server this device is gone (sign-out). Best-effort: resolves
 * `false` (never throws) when signed out or the request fails.
 */
export async function unregisterThisDevice(): Promise<boolean> {
  if (!getServerSession()) return false;
  try {
    const deviceId = await getOrCreateDeviceId();
    const resp = await serverPost<{ removed: boolean }>("/api/devices/unregister", { deviceId });
    return resp?.removed === true;
  } catch {
    return false;
  }
}

/** This phone's manual override ("auto" unless the user picked On/Off in settings). */
export async function getNotifyOverride(): Promise<NotifyOverride> {
  try {
    const raw = await SecureStore.getItemAsync(OVERRIDE_KEY);
    return raw === "on" || raw === "off" || raw === "auto" ? raw : "auto";
  } catch {
    return "auto";
  }
}

/** Persists the manual override; a failed write is swallowed (Auto is the safe default). */
export async function setNotifyOverride(override: NotifyOverride): Promise<void> {
  try {
    await SecureStore.setItemAsync(OVERRIDE_KEY, override);
  } catch {
    // Next read falls back to "auto".
  }
}
