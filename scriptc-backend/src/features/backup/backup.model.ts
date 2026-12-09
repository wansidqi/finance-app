import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const backupMetadataTable: TableDef = {
  name: "backup_metadata",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "drive_file_id", kind: "str", required: false, nullable: true, writable: true },
    { name: "filename", kind: "str", required: true, nullable: false, writable: true },
    { name: "schema_version", kind: "int", required: true, nullable: false, writable: true },
    { name: "app_version", kind: "str", required: true, nullable: false, writable: true },
    { name: "size_bytes", kind: "int", required: false, nullable: false, writable: true },
    { name: "encrypted", kind: "bool", required: false, nullable: false, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "error_message", kind: "text", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS backup_metadata (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  drive_file_id VARCHAR(255) NULL,
  filename VARCHAR(255) NOT NULL,
  schema_version INT NOT NULL,
  app_version VARCHAR(255) NOT NULL,
  size_bytes INT NOT NULL DEFAULT 0,
  encrypted TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(255) NOT NULL DEFAULT 'PENDING',
  error_message TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_backup_metadata_user (user_id)
)`,
};

export const backupSettingsTable: TableDef = {
  name: "backup_settings",
  singleton: true,
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "auto_backup_enabled", kind: "bool", required: false, nullable: false, writable: true },
    { name: "encryption_enabled", kind: "bool", required: false, nullable: false, writable: true },
    { name: "retention_daily", kind: "int", required: false, nullable: false, writable: true },
    { name: "retention_weekly", kind: "int", required: false, nullable: false, writable: true },
    { name: "retention_monthly", kind: "int", required: false, nullable: false, writable: true },
    { name: "google_account_email", kind: "str", required: false, nullable: true, writable: true },
    { name: "last_backup_at", kind: "str", required: false, nullable: true, writable: true },
    { name: "last_backup_status", kind: "str", required: false, nullable: true, writable: true },
    { name: "last_backup_error", kind: "text", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS backup_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  auto_backup_enabled TINYINT(1) NOT NULL DEFAULT 0,
  encryption_enabled TINYINT(1) NOT NULL DEFAULT 0,
  retention_daily INT NOT NULL DEFAULT 1,
  retention_weekly INT NOT NULL DEFAULT 0,
  retention_monthly INT NOT NULL DEFAULT 0,
  google_account_email VARCHAR(255) NULL,
  last_backup_at VARCHAR(255) NULL,
  last_backup_status VARCHAR(255) NULL,
  last_backup_error TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_user (user_id)
)`,
};
