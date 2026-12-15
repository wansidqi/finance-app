import type { TableDef } from "../../shared/crud";

// Remembers which device row became which server row, so an import can be repeated safely
// and later tables can point at the new ids. One row per (user, device, table, device id).
/**
 * One row per account: the activation latch flipped by POST /import/activate
 * for an account that started empty on the server (no source device, so
 * source_id stays NULL). Its presence means the account is activated and the
 * server mirror may be pulled. (Historically also set by the retired
 * one-time phone -> server replace import.)
 */
export const dataSeedStateTable: TableDef = {
  name: "data_seed_state",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS data_seed_state (
  user_id VARCHAR(64) NOT NULL PRIMARY KEY,
  source_id VARCHAR(64) NULL,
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
