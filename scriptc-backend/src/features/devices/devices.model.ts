import type { TableDef } from "../../shared/crud";

// Server-only table (no device equivalent). Not part of import/export: it records which
// devices a user has signed in from, so reminder notifications have a single owner per
// user across devices. `columns` is empty because nothing here goes through crud; the
// feature's service issues raw queries scoped by user_id.
export const userDevicesTable: TableDef = {
  name: "user_devices",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS user_devices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  device_name VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_user_devices (user_id, device_id),
  KEY idx_user_devices_user (user_id)
)`,
};
