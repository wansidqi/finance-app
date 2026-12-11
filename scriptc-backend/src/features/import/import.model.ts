import type { TableDef } from "../../shared/crud";

// Remembers which device row became which server row, so an import can be repeated safely
// and later tables can point at the new ids. One row per (user, device, table, device id).
/**
 * One row per account, set by the one-time replace import (phone -> server).
 * Its presence means a phone's data has already replaced the server's, so the
 * server is the master copy and no further replace push is allowed (from any
 * device). Additive imports (retries, file uploads) are unaffected.
 */
export const dataSeedStateTable: TableDef = {
  name: "data_seed_state",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS data_seed_state (
  user_id VARCHAR(64) NOT NULL PRIMARY KEY,
  source_id VARCHAR(64) NOT NULL,
  seeded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
)`,
};

export const importMapTable: TableDef = {
  name: "import_map",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS import_map (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  source_id VARCHAR(64) NOT NULL,
  table_name VARCHAR(64) NOT NULL,
  old_id INT NOT NULL,
  new_id INT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_0 (user_id, source_id, table_name, old_id)
)`,
};
