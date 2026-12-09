import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const assetsTable: TableDef = {
  name: "assets",
  writable: ["name", "type", "balance"],
  ddl: `CREATE TABLE IF NOT EXISTS assets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  name VARCHAR(255) NOT NULL,
  type VARCHAR(50) NOT NULL,
  balance DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
