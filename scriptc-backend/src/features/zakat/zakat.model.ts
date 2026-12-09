import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const zakatTrackerTable: TableDef = {
  name: "zakat_tracker",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "category", kind: "str", required: true, nullable: false, writable: true },
    { name: "last_paid_date", kind: "str", required: false, nullable: true, writable: true },
    { name: "haul_start_date", kind: "str", required: false, nullable: true, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS zakat_tracker (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  category VARCHAR(255) NOT NULL,
  last_paid_date VARCHAR(255) NULL,
  haul_start_date VARCHAR(255) NULL,
  status VARCHAR(255) NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_zakat_tracker_user (user_id),
  UNIQUE KEY uq_0 (user_id, category)
)`,
};
