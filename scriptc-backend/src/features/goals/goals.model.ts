import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const goalsTable: TableDef = {
  name: "goals",
  encryptedColumns: ["name"],
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "name", kind: "str", required: true, nullable: false, writable: true },
    { name: "icon", kind: "str", required: false, nullable: true, writable: true },
    { name: "target_amount", kind: "num", required: true, nullable: false, writable: true },
    { name: "target_date", kind: "str", required: false, nullable: true, writable: true },
    { name: "note", kind: "text", required: false, nullable: true, writable: true },
    { name: "folder", kind: "str", required: false, nullable: true, writable: true },
    { name: "priority", kind: "int", required: false, nullable: false, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "completed_amount", kind: "num", required: false, nullable: true, writable: true },
    { name: "completed_at", kind: "str", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS goals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  name TEXT NOT NULL,
  icon VARCHAR(255) NULL,
  target_amount DOUBLE NOT NULL,
  target_date VARCHAR(255) NULL,
  note TEXT NULL,
  folder VARCHAR(255) NULL,
  priority INT NOT NULL DEFAULT 0,
  status VARCHAR(255) NOT NULL DEFAULT 'ACTIVE',
  completed_amount DOUBLE NULL,
  completed_at VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_goals_user (user_id)
)`,
};

export const goalSourcesTable: TableDef = {
  name: "goal_sources",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "goal_id", kind: "int", required: true, nullable: false, writable: true },
    { name: "allocation_id", kind: "int", required: true, nullable: false, writable: true },
    { name: "earmark_amount", kind: "num", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS goal_sources (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  goal_id INT NOT NULL,
  allocation_id INT NOT NULL,
  earmark_amount DOUBLE NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_goal_sources_user (user_id),
  UNIQUE KEY uq_0 (user_id, goal_id, allocation_id),
  KEY idx_0 (goal_id),
  KEY idx_1 (allocation_id)
)`,
};
