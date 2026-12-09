import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const pendingTransactionsTable: TableDef = {
  name: "pending_transactions",
  writable: ["raw_text", "amount", "status"],
  ddl: `CREATE TABLE IF NOT EXISTS pending_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  raw_text TEXT NOT NULL,
  amount DECIMAL(14,2) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};

export const captureAccountRulesTable: TableDef = {
  name: "capture_account_rules",
  writable: ["asset_id", "matcher"],
  ddl: `CREATE TABLE IF NOT EXISTS capture_account_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  asset_id INT NOT NULL,
  matcher VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
