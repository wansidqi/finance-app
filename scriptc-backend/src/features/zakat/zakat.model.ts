import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const zakatTrackerTable: TableDef = {
  name: "zakat_tracker",
  writable: ["haul_start_at", "amount_due", "paid_at"],
  ddl: `CREATE TABLE IF NOT EXISTS zakat_tracker (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  haul_start_at DATETIME NULL,
  amount_due DECIMAL(14,2) NULL,
  paid_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
