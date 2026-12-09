import type { TableDef } from "../../shared/crud";

// Ported from mobile/local/db.ts. Column names are the on-device names (snake_case) and
// are used as-is in the JSON API. INTEGER ids/flags stay numbers; REAL -> DOUBLE;
// ISO timestamps -> DATETIME(3) (converted at the API edge); BLOB -> base64 over the wire.
export const paymentRemindersTable: TableDef = {
  name: "payment_reminders",
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "name", kind: "str", required: true, nullable: false, writable: true },
    { name: "category", kind: "str", required: false, nullable: false, writable: true },
    { name: "amount", kind: "num", required: false, nullable: false, writable: true },
    { name: "recurrence", kind: "str", required: false, nullable: false, writable: true },
    { name: "recurrence_interval_days", kind: "int", required: false, nullable: true, writable: true },
    { name: "next_due_date", kind: "str", required: true, nullable: false, writable: true },
    { name: "last_paid_date", kind: "str", required: false, nullable: true, writable: true },
    { name: "note", kind: "text", required: false, nullable: true, writable: true },
    { name: "status", kind: "str", required: false, nullable: false, writable: true },
    { name: "notification_mode", kind: "str", required: false, nullable: false, writable: true },
    { name: "notification_offsets_days", kind: "text", required: false, nullable: true, writable: true },
    { name: "notification_hour", kind: "int", required: false, nullable: true, writable: true },
    { name: "notification_minute", kind: "int", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS payment_reminders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(255) NOT NULL DEFAULT 'other',
  amount DOUBLE NOT NULL DEFAULT 0,
  recurrence VARCHAR(255) NOT NULL DEFAULT 'monthly',
  recurrence_interval_days INT NULL,
  next_due_date VARCHAR(255) NOT NULL,
  last_paid_date VARCHAR(255) NULL,
  note TEXT NULL,
  status VARCHAR(255) NOT NULL DEFAULT 'ACTIVE',
  notification_mode VARCHAR(255) NOT NULL DEFAULT 'global',
  notification_offsets_days TEXT NULL,
  notification_hour INT NULL,
  notification_minute INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_payment_reminders_user (user_id)
)`,
};

export const reminderNotificationSettingsTable: TableDef = {
  name: "reminder_notification_settings",
  singleton: true,
  columns: [
    { name: "id", kind: "int", required: false, nullable: false, writable: false },
    { name: "user_id", kind: "str", required: false, nullable: false, writable: false },
    { name: "mode", kind: "str", required: false, nullable: false, writable: true },
    { name: "custom_offsets_days", kind: "text", required: false, nullable: true, writable: true },
    { name: "custom_hour", kind: "int", required: false, nullable: true, writable: true },
    { name: "custom_minute", kind: "int", required: false, nullable: true, writable: true },
    { name: "created_at", kind: "ts", required: false, nullable: false, writable: true },
    { name: "updated_at", kind: "ts", required: false, nullable: false, writable: false },
  ],
  ddl: `CREATE TABLE IF NOT EXISTS reminder_notification_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  mode VARCHAR(255) NOT NULL DEFAULT 'default',
  custom_offsets_days TEXT NULL,
  custom_hour INT NULL,
  custom_minute INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_user (user_id)
)`,
};
