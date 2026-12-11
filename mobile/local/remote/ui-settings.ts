import { serverGet, serverPut } from "../server-api";

/**
 * Server-backed slice of ui_settings: the hide-amounts flag and per-user
 * settings captured from the phone (state_key for nisab, tz offset). Theme and
 * dock slots stay device-local by design and never come through here.
 */
export interface RemoteUiSettings {
  hide_amounts?: number;
  state_key?: string | null;
  tz_offset_minutes?: number | null;
  theme_id?: string;
  custom_theme?: string | null;
  dock_slots?: string | null;
  [key: string]: unknown;
}

export async function getUiSettings(): Promise<RemoteUiSettings> {
  return serverGet<RemoteUiSettings>("/api/ui-settings");
}

export async function putUiSettings(patch: Record<string, unknown>): Promise<RemoteUiSettings> {
  return serverPut<RemoteUiSettings>("/api/ui-settings", patch);
}
