import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const vaultDocumentsTable: TableDef = {
  name: "vault_documents",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "category", kind: "str", required: true, nullable: false, writable: true },
    { name: "name", kind: "str", required: true, nullable: false, writable: true },
    { name: "file_name", kind: "str", required: true, nullable: false, writable: true },
    { name: "mime_type", kind: "str", required: true, nullable: false, writable: true },
    { name: "size_bytes", kind: "int", required: true, nullable: false, writable: true },
    { name: "data", kind: "blob", required: true, nullable: false, writable: true },
    { name: "storage_key", kind: "str", required: false, nullable: true, writable: true },
    { name: "expiry_date", kind: "str", required: false, nullable: true, writable: true },
    { name: "note", kind: "text", required: false, nullable: true, writable: true },
    { name: "folder", kind: "str", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS vault_documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  category VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(255) NOT NULL,
  size_bytes INT NOT NULL,
  data LONGBLOB NOT NULL,
  storage_key VARCHAR(255) NULL,
  expiry_date VARCHAR(255) NULL,
  note TEXT NULL,
  folder VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_vault_documents_user (user_id)
)`,
};
