import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const recurringTransactionsTable: TableDef = {
  name: "recurring_transactions",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "type", kind: "str", required: true, nullable: false, writable: true },
    { name: "amount", kind: "num", required: true, nullable: false, writable: true },
    { name: "description", kind: "text", required: false, nullable: true, writable: true },
    { name: "category", kind: "str", required: false, nullable: true, writable: true },
    { name: "allocation_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "to_allocation_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "day_of_month", kind: "int", required: true, nullable: false, writable: true },
    { name: "frequency", kind: "str", required: false, nullable: false, writable: true },
    { name: "next_due", kind: "str", required: true, nullable: false, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS recurring_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  type VARCHAR(255) NOT NULL,
  amount DOUBLE NOT NULL,
  description TEXT NULL,
  category VARCHAR(255) NULL,
  allocation_id INT NULL,
  to_allocation_id INT NULL,
  day_of_month INT NOT NULL,
  frequency VARCHAR(255) NOT NULL DEFAULT 'MONTHLY',
  next_due VARCHAR(255) NOT NULL,
  status VARCHAR(255) NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_recurring_transactions_user (user_id)
)`,
};
