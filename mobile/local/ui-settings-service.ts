import { parseDockSlots } from "@/constants/destinations";
import { parseCustom, type CustomTheme } from "@/constants/themes";
import { getDb } from "./db";
import { shouldUseLocalReads } from "./data-source";
import * as remote from "./remote/ui-settings";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";

async function getHideAmountsLocal(): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ hide_amounts: number }>(
    "SELECT hide_amounts FROM ui_settings WHERE id = 1",
  );
  return row?.hide_amounts === 1;
}

export async function getHideAmounts(): Promise<boolean> {
  if (!(await shouldUseLocalReads())) {
    try {
      const settings = await remote.getUiSettings();
      if (typeof settings.hide_amounts === "number") {
        const value = settings.hide_amounts === 1;
        if (value !== (await getHideAmountsLocal())) await setHideAmountsLocal(value);
        return value;
      }
    } catch (err) {
      if (isOfflineError(err)) noteOfflineFallback();
      // Any failure: the local copy is the fallback (it mirrors the last server value).
    }
  }
  return getHideAmountsLocal();
}

async function getThemeSettingsLocal(): Promise<{ themeId: string; custom: CustomTheme }> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ theme_id: string; custom_theme: string | null }>(
    "SELECT theme_id, custom_theme FROM ui_settings WHERE id = 1",
  );
  return { themeId: row?.theme_id ?? "teal", custom: parseCustom(row?.custom_theme) };
}

const SETTINGS_PULL_BUDGET_MS = 1500;

type RemoteSettings = Awaited<ReturnType<typeof remote.getUiSettings>>;

/** Races a settings pull against the budget; null on timeout (the request continues in the background). */
async function raceSettingsPull(pending: Promise<RemoteSettings>): Promise<RemoteSettings | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SETTINGS_PULL_BUDGET_MS);
  });
  try {
    return await Promise.race([pending, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Server mode: serve the server's theme if it answers within the budget (startup must
 * not block on a slow/unreachable server), otherwise serve the local copy now and
 * let the same request update the local copy in the background for next launch.
 */
export async function getThemeSettings(): Promise<{ themeId: string; custom: CustomTheme }> {
  if (!(await shouldUseLocalReads())) {
    const pending = remote.getUiSettings();
    let settings: RemoteSettings | null = null;
    let timedOut = false;
    try {
      settings = await raceSettingsPull(pending);
      timedOut = settings === null;
    } catch (err) {
      if (isOfflineError(err)) noteOfflineFallback();
    }
    if (settings !== null && typeof settings.theme_id === "string") {
      const custom = parseCustom(settings.custom_theme ?? null);
      await setThemeSettingsLocal(settings.theme_id, settings.custom_theme ? custom : undefined);
      return { themeId: settings.theme_id, custom };
    }
    if (timedOut) {
      // Slow server: update the local copy whenever the answer lands, serve local now.
      pending
        .then(async (s) => {
          if (typeof s.theme_id === "string") await setThemeSettingsLocal(s.theme_id, s.custom_theme ? parseCustom(s.custom_theme) : undefined);
        })
        .catch(() => {});
    }
  }
  return getThemeSettingsLocal();
}

/** Saves the active theme id; `custom` is only overwritten when given. */
async function setThemeSettingsLocal(id: string, custom?: CustomTheme): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO ui_settings (id, theme_id, custom_theme, updated_at)
     VALUES (1, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(id) DO UPDATE SET
       theme_id = excluded.theme_id,
       custom_theme = COALESCE(excluded.custom_theme, ui_settings.custom_theme),
       updated_at = CURRENT_TIMESTAMP`,
    id,
    custom ? JSON.stringify(custom) : null,
  );
}

export async function setThemeSettings(id: string, custom?: CustomTheme): Promise<void> {
  await setThemeSettingsLocal(id, custom);
  if (!(await shouldUseLocalReads())) {
    await remote
      .putUiSettings({ theme_id: id, ...(custom ? { custom_theme: JSON.stringify(custom) } : {}) })
      .catch(() => {});
  }
}

async function getDockSlotsLocal(): Promise<string[]> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ dock_slots: string | null }>("SELECT dock_slots FROM ui_settings WHERE id = 1");
  return parseDockSlots(row?.dock_slots);
}

/** Server mode: race the server's dock slots within the same budget as the theme (see getThemeSettings). */
export async function getDockSlots(): Promise<string[]> {
  if (!(await shouldUseLocalReads())) {
    const pending = remote.getUiSettings();
    let settings: RemoteSettings | null = null;
    let timedOut = false;
    try {
      settings = await raceSettingsPull(pending);
      timedOut = settings === null;
    } catch (err) {
      if (isOfflineError(err)) noteOfflineFallback();
    }
    if (settings !== null && typeof settings.dock_slots === "string") {
      const slots = parseDockSlots(settings.dock_slots);
      if (JSON.stringify(slots) !== JSON.stringify(await getDockSlotsLocal())) await setDockSlotsLocal(slots);
      return slots;
    }
    if (timedOut) {
      pending
        .then(async (s) => {
          if (typeof s.dock_slots === "string") {
            const slots = parseDockSlots(s.dock_slots);
            if (JSON.stringify(slots) !== JSON.stringify(await getDockSlotsLocal())) await setDockSlotsLocal(slots);
          }
        })
        .catch(() => {});
    }
  }
  return getDockSlotsLocal();
}

async function setDockSlotsLocal(slots: string[]): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO ui_settings (id, dock_slots, updated_at)
     VALUES (1, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(id) DO UPDATE SET
       dock_slots = excluded.dock_slots,
       updated_at = CURRENT_TIMESTAMP`,
    JSON.stringify(slots),
  );
}

export async function setDockSlots(slots: string[]): Promise<void> {
  await setDockSlotsLocal(slots);
  if (!(await shouldUseLocalReads())) {
    await remote.putUiSettings({ dock_slots: JSON.stringify(slots) }).catch(() => {});
  }
}

async function setHideAmountsLocal(value: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO ui_settings (id, hide_amounts, updated_at)
     VALUES (1, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(id) DO UPDATE SET
       hide_amounts = excluded.hide_amounts,
       updated_at = CURRENT_TIMESTAMP`,
    value ? 1 : 0,
  );
}

export async function setHideAmounts(value: boolean): Promise<void> {
  await setHideAmountsLocal(value);
  if (!(await shouldUseLocalReads())) {
    // Best effort: offline, the local copy wins until the next successful set.
    await remote.putUiSettings({ hide_amounts: value }).catch(() => {});
  }
}
