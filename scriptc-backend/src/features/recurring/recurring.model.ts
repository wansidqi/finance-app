import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const recurringTransactionsTable: TableDef = {
  name: "recurring_transactions",
  writable: ["amount", "frequency", "next_run_at"],
  ddl: `CREATE TABLE IF NOT EXISTS recurring_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  amount DECIMAL(14,2) NOT NULL,
  frequency VARCHAR(20) NOT NULL,
  next_run_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
