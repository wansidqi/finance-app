import { parseDockSlots } from "@/constants/destinations";
import { parseCustom, type CustomTheme } from "@/constants/themes";
import { getDb } from "./db";

export async function getHideAmounts(): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ hide_amounts: number }>(
    "SELECT hide_amounts FROM ui_settings WHERE id = 1",
  );
  return row?.hide_amounts === 1;
}

export async function getThemeSettings(): Promise<{ themeId: string; custom: CustomTheme }> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ theme_id: string; custom_theme: string | null }>(
    "SELECT theme_id, custom_theme FROM ui_settings WHERE id = 1",
  );
  return { themeId: row?.theme_id ?? "teal", custom: parseCustom(row?.custom_theme) };
}

/** Saves the active theme id; `custom` is only overwritten when given. */
export async function setThemeSettings(id: string, custom?: CustomTheme): Promise<void> {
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

export async function getDockSlots(): Promise<string[]> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ dock_slots: string | null }>("SELECT dock_slots FROM ui_settings WHERE id = 1");
  return parseDockSlots(row?.dock_slots);
}

export async function setDockSlots(slots: string[]): Promise<void> {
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

export async function setHideAmounts(value: boolean): Promise<void> {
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
