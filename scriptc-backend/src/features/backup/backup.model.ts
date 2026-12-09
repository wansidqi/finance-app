import type { TableDef } from "../../shared/crud";

// TODO: port the full column set from mobile/local/db.ts (see migration.md).
// Column names are the DB names (snake_case) and are used as-is in the JSON API.
export const backupMetadataTable: TableDef = {
  name: "backup_metadata",
  writable: ["file_name", "size_bytes", "schema_version"],
  ddl: `CREATE TABLE IF NOT EXISTS backup_metadata (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL, -- no auth on-device today; required server-side
  file_name VARCHAR(255) NOT NULL,
  size_bytes INT NULL,
  schema_version INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`,
};
