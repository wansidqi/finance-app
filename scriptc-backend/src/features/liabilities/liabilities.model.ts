import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const liabilitiesTable: TableDef = {
  name: "liabilities",
  encryptedColumns: ["name"],
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "category", kind: "str", required: true, nullable: false, writable: true },
    { name: "name", kind: "str", required: false, nullable: true, writable: true },
    { name: "total_balance", kind: "num", required: false, nullable: true, writable: true },
    { name: "monthly_payment", kind: "num", required: false, nullable: false, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "reminder_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "pay_from_asset_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS liabilities (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  category VARCHAR(255) NOT NULL,
  name TEXT NULL,
  total_balance DOUBLE NULL,
  monthly_payment DOUBLE NOT NULL DEFAULT 0,
  status VARCHAR(255) NOT NULL DEFAULT 'ACTIVE',
  reminder_id INT NULL,
  pay_from_asset_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_liabilities_user (user_id)
)`,
};

export const liabilityPaymentsTable: TableDef = {
  name: "liability_payments",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "liability_id", kind: "int", required: true, nullable: false, writable: true },
    { name: "amount", kind: "num", required: true, nullable: false, writable: true },
    { name: "paid_date", kind: "ts", required: false, nullable: false, writable: true },
    { name: "note", kind: "text", required: false, nullable: true, writable: true },
    { name: "transaction_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "balance_applied", kind: "num", required: false, nullable: true, writable: true },
    { name: "closed", kind: "bool", required: false, nullable: true, writable: true },
    { name: "previous_fields", kind: "text", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS liability_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  liability_id INT NOT NULL,
  amount DOUBLE NOT NULL,
  paid_date DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  note TEXT NULL,
  transaction_id INT NULL,
  balance_applied DOUBLE NULL,
  closed TINYINT(1) NULL,
  previous_fields TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_liability_payments_user (user_id),
  KEY idx_0 (liability_id)
)`,
};
