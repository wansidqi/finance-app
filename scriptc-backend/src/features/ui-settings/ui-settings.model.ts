import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const uiSettingsTable: TableDef = {
  name: "ui_settings",
  singleton: true,
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "hide_amounts", kind: "bool", required: false, nullable: false, writable: true },
    { name: "theme_id", kind: "str", required: false, nullable: false, writable: true },
    { name: "custom_theme", kind: "text", required: false, nullable: true, writable: true },
    { name: "dock_slots", kind: "text", required: false, nullable: true, writable: true },
    // Server-only per-user settings captured from the client (see drift test exceptions):
    // the Malaysian state for nisab, and the latest X-Tz-Offset the phone sent.
    { name: "state_key", kind: "str", required: false, nullable: true, writable: true },
    { name: "tz_offset_minutes", kind: "int", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS ui_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  hide_amounts TINYINT(1) NOT NULL DEFAULT 0,
  theme_id VARCHAR(255) NOT NULL DEFAULT 'teal',
  custom_theme TEXT NULL,
  dock_slots TEXT NULL,
  state_key VARCHAR(255) NULL,
  tz_offset_minutes INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_user (user_id)
)`,
};
