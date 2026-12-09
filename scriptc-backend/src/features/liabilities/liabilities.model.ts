import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const liabilitiesTable: TableDef = {
  name: "liabilities",
  writable: ["name", "principal", "outstanding"],
  ddl: `CREATE TABLE IF NOT EXISTS liabilities (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  name VARCHAR(255) NOT NULL,
  principal DECIMAL(14,2) NOT NULL,
  outstanding DECIMAL(14,2) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
