import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const transactionsTable: TableDef = {
  name: "transactions",
  writable: ["type", "amount", "category", "occurred_at"],
  ddl: `CREATE TABLE IF NOT EXISTS transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  type VARCHAR(20) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  category VARCHAR(100) NULL,
  occurred_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
