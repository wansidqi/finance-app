import type { TableDef } from "../../shared/crud";

// Server-only tables (no device equivalent). Not part of import/export: they hold
// credentials, not app data. `columns` is empty because nothing here goes through crud.

/** One row per account. user_id elsewhere in the schema is users.id. */
export const usersTable: TableDef = {
  name: "users",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_login_at DATETIME(3) NULL,
  UNIQUE KEY uq_users_email (email)
)`,
};

/**
 * A signed-in device. Only the SHA-256 of the session key is stored, so a copy of this
 * table cannot be used to sign in. method is how the session was opened (password | otp).
 */
export const authSessionsTable: TableDef = {
  name: "auth_sessions",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS auth_sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL,
  user_id VARCHAR(64) NOT NULL,
  method VARCHAR(16) NOT NULL,
  device VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_used_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_auth_sessions_token (token_hash),
  KEY idx_auth_sessions_user (user_id)
)`,
};

/** One-time email sign-in codes. Only the hash of the code is stored. */
export const authLoginCodesTable: TableDef = {
  name: "auth_login_codes",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS auth_login_codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  KEY idx_auth_login_codes_user (user_id, created_at)
)`,
};

/** Failed sign-in attempts per email, for throttling. Old rows are pruned as new ones arrive. */
export const authFailuresTable: TableDef = {
  name: "auth_failures",
  columns: [],
  ddl: `CREATE TABLE IF NOT EXISTS auth_failures (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_auth_failures_email (email, created_at)
)`,
};
