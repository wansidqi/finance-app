import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const pendingTransactionsTable: TableDef = {
  name: "pending_transactions",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "source", kind: "str", required: true, nullable: false, writable: true },
    { name: "source_label", kind: "str", required: false, nullable: true, writable: true },
    { name: "type", kind: "str", required: true, nullable: false, writable: true },
    { name: "amount", kind: "num", required: true, nullable: false, writable: true },
    { name: "merchant", kind: "str", required: false, nullable: true, writable: true },
    { name: "occurred_at", kind: "ts", required: true, nullable: false, writable: true },
    { name: "raw_text", kind: "text", required: false, nullable: true, writable: true },
    { name: "source_app", kind: "str", required: false, nullable: true, writable: true },
    { name: "account_hint", kind: "str", required: false, nullable: true, writable: true },
    { name: "fingerprint", kind: "str", required: true, nullable: false, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "transaction_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS pending_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  source VARCHAR(255) NOT NULL,
  source_label VARCHAR(255) NULL,
  type VARCHAR(255) NOT NULL,
  amount DOUBLE NOT NULL,
  merchant VARCHAR(255) NULL,
  occurred_at DATETIME(3) NOT NULL,
  raw_text TEXT NULL,
  source_app VARCHAR(255) NULL,
  account_hint VARCHAR(255) NULL,
  fingerprint VARCHAR(255) NOT NULL,
  status VARCHAR(255) NOT NULL DEFAULT 'pending',
  transaction_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_pending_transactions_user (user_id),
  UNIQUE KEY uq_0 (user_id, fingerprint),
  KEY idx_0 (status)
)`,
};

export const captureAccountRulesTable: TableDef = {
  name: "capture_account_rules",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "source_app", kind: "str", required: true, nullable: false, writable: true },
    { name: "account_hint", kind: "str", required: false, nullable: false, writable: true },
    { name: "allocation_id", kind: "int", required: true, nullable: false, writable: true },
    { name: "asset_id", kind: "int", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS capture_account_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  source_app VARCHAR(255) NOT NULL,
  account_hint VARCHAR(255) NOT NULL DEFAULT '',
  allocation_id INT NOT NULL,
  asset_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_capture_account_rules_user (user_id),
  UNIQUE KEY uq_0 (user_id, source_app, account_hint)
)`,
};
