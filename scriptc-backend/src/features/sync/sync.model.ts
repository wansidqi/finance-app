import type { TableDef } from "../../shared/crud";

// Server-only dedup record for offline write queues: one row per (user, client_uuid)
// a phone generated offline. A retry of the same queued write finds its row instead
// of applying twice. Written in the same transaction as the write it guards.
export const syncDedupTable: TableDef = {
  name: "sync_dedup",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS sync_dedup (
  user_id VARCHAR(64) NOT NULL,
  client_uuid VARCHAR(64) NOT NULL,
  entity VARCHAR(32) NOT NULL,
  entity_id INT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, client_uuid)
)`,
};
