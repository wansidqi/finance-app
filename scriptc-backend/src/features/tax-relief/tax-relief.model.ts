import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const taxReliefCapsTable: TableDef = {
  name: "tax_relief_caps",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "assessment_year", kind: "int", required: true, nullable: false, writable: true },
    { name: "category_key", kind: "str", required: true, nullable: false, writable: true },
    { name: "cap_amount", kind: "num", required: true, nullable: false, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS tax_relief_caps (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  assessment_year INT NOT NULL,
  category_key VARCHAR(255) NOT NULL,
  cap_amount DOUBLE NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_tax_relief_caps_user (user_id),
  UNIQUE KEY uq_0 (user_id, assessment_year, category_key)
)`,
};

// Per-user state of the LHDN relief-page check (ported from mobile's lhdn_sync_state). Internal,
// not exposed row-by-row: pending_diffs / last_unmatched are JSON text.
export const lhdnSyncStateTable: TableDef = {
  name: "lhdn_sync_state",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS lhdn_sync_state (
  user_id VARCHAR(64) NOT NULL PRIMARY KEY,
  last_checked_at VARCHAR(40) NULL,
  pending_diffs TEXT NULL,
  last_unmatched TEXT NULL,
  last_error TEXT NULL
)`,
};
