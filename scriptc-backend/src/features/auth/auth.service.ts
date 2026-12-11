import { query, transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import type { Row } from "../../shared/crud";
import { config } from "../../shared/config";
import { HttpError } from "../../shared/errors";
import { allTables } from "../../shared/schema";
import { deleteObject } from "../../shared/storage";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  newLoginCode,
  newSessionToken,
  newUserId,
  sha256Hex,
  verifyPassword,
} from "./auth.crypto";
import { mailConfigured, sendLoginCode } from "./auth.mailer";

// Sessions last 90 days from their last use. last_used_at/expires_at are written at most once
// an hour per session, so a busy phone does not turn every read into a write.
const SESSION_DAYS = 90;
const CODE_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_SECONDS = 60;
const CODES_PER_HOUR = 5;
const FAILURE_WINDOW_MINUTES = 15;
const MAX_FAILURES = 10;
// A session opened with an email code may set a new password without the old one (that is the
// "forgot my password" path) for this long after it was opened.
const OTP_PASSWORD_RESET_MINUTES = 15;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;

export type AuthMethod = "password" | "otp";

export interface SessionInfo {
  userId: string;
  sessionId: number;
  method: AuthMethod;
}

export interface SignedIn {
  token: string;
  user: { id: string; email: string };
}

async function rows(q: Q, sql: string, params: unknown[]): Promise<Row[]> {
  return (await q(sql, params)) as Row[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normaliseEmail(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(400, "email is required");
  const email = value.trim().toLowerCase();
  if (email.length > 255 || !EMAIL.test(email)) throw new HttpError(400, "email is not valid");
  return email;
}

function checkNewPassword(value: unknown): string {
  if (typeof value !== "string" || value.length < MIN_PASSWORD) {
    throw new HttpError(400, `password must be at least ${MIN_PASSWORD} characters`);
  }
  if (value.length > MAX_PASSWORD) throw new HttpError(400, `password must be at most ${MAX_PASSWORD} characters`);
  return value;
}

function device(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 255) : null;
}

// ------------------------------------------------------------------ throttling

async function tooManyFailures(email: string): Promise<boolean> {
  const r = await rows(query, `SELECT COUNT(*) AS n FROM auth_failures WHERE email = ? AND created_at > NOW(3) - INTERVAL ${FAILURE_WINDOW_MINUTES} MINUTE`, [email]);
  return Number(r[0]?.n ?? 0) >= MAX_FAILURES;
}

async function guard(email: string): Promise<void> {
  if (await tooManyFailures(email)) {
    throw new HttpError(429, `Too many attempts. Try again in ${FAILURE_WINDOW_MINUTES} minutes.`);
  }
}

async function recordFailure(email: string): Promise<void> {
  await query("INSERT INTO auth_failures (email) VALUES (?)", [email]);
  await query("DELETE FROM auth_failures WHERE created_at < NOW(3) - INTERVAL 1 DAY", []);
}

async function clearFailures(email: string): Promise<void> {
  await query("DELETE FROM auth_failures WHERE email = ?", [email]);
}

// -------------------------------------------------------------------- sessions

async function openSession(q: Q, userId: string, method: AuthMethod, deviceName: string | null): Promise<string> {
  const token = newSessionToken();
  await q(
    `INSERT INTO auth_sessions (token_hash, user_id, method, device, expires_at) VALUES (?, ?, ?, ?, NOW(3) + INTERVAL ${SESSION_DAYS} DAY)`,
    [sha256Hex(token), userId, method, deviceName],
  );
  await q("UPDATE users SET last_login_at = NOW(3) WHERE id = ?", [userId]);
  return token;
}

/** The session a key belongs to, or null when it is unknown or expired. Extends it on use. */
export async function authenticate(token: string): Promise<SessionInfo | null> {
  if (token === "") return null;
  const found = await rows(
    query,
    "SELECT id, user_id, method, last_used_at < NOW(3) - INTERVAL 1 HOUR AS stale FROM auth_sessions WHERE token_hash = ? AND expires_at > NOW(3)",
    [sha256Hex(token)],
  );
  if (found.length === 0) return null;
  const s = found[0];
  if (Number(s.stale) === 1) {
    await query(`UPDATE auth_sessions SET last_used_at = NOW(3), expires_at = NOW(3) + INTERVAL ${SESSION_DAYS} DAY WHERE id = ?`, [s.id]);
  }
  return { userId: String(s.user_id), sessionId: Number(s.id), method: s.method === "otp" ? "otp" : "password" };
}

export async function signOut(sessionId: number): Promise<void> {
  await query("DELETE FROM auth_sessions WHERE id = ?", [sessionId]);
}

/** Signs out every device, or every device but the current one. Returns how many were removed. */
export async function signOutAll(userId: string, keepSessionId: number | null): Promise<number> {
  const r = (await query(
    keepSessionId === null ? "DELETE FROM auth_sessions WHERE user_id = ?" : "DELETE FROM auth_sessions WHERE user_id = ? AND id <> ?",
    keepSessionId === null ? [userId] : [userId, keepSessionId],
  )) as { affectedRows: number };
  return r.affectedRows;
}

// ---------------------------------------------------------- register / password

export async function register(body: Record<string, unknown>): Promise<SignedIn> {
  if (!config.authAllowRegistration) throw new HttpError(403, "New accounts are closed on this server");
  const email = normaliseEmail(body.email);
  const password = checkNewPassword(body.password);
  const id = newUserId();
  const hash = hashPassword(password);
  try {
    const token = (await transaction(async (q) => {
      await q("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)", [id, email, hash]);
      return openSession(q, id, "password", device(body.device));
    })) as string;
    return { token, user: { id, email } };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if ((err as { code?: number }).code === 1062) throw new HttpError(409, "An account with this email already exists");
    throw err;
  }
}

export async function login(body: Record<string, unknown>): Promise<SignedIn> {
  const email = normaliseEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  await guard(email);
  const found = await rows(query, "SELECT id, password_hash FROM users WHERE email = ?", [email]);
  // Hash even for an unknown email, so the answer time does not tell which emails have accounts.
  const ok = verifyPassword(password, found.length > 0 ? String(found[0].password_hash) : DUMMY_PASSWORD_HASH) && found.length > 0;
  if (!ok) {
    await recordFailure(email);
    throw new HttpError(401, "Wrong email or password");
  }
  await clearFailures(email);
  const id = String(found[0].id);
  const token = (await transaction((q) => openSession(q, id, "password", device(body.device)))) as string;
  return { token, user: { id, email } };
}

/**
 * Proves the caller is the account owner: the current password, or (forgot-password path) a session that was opened
 * with an email code in the last ${OTP_PASSWORD_RESET_MINUTES} minutes.
 */
async function confirmIdentity(session: SessionInfo, password: unknown, storedHash: unknown): Promise<void> {
  if (typeof password === "string" && password !== "") {
    if (!verifyPassword(password, String(storedHash))) throw new HttpError(400, "Current password is wrong");
    return;
  }
  const fresh = await rows(
    query,
    `SELECT id FROM auth_sessions WHERE id = ? AND method = 'otp' AND created_at > NOW(3) - INTERVAL ${OTP_PASSWORD_RESET_MINUTES} MINUTE`,
    [session.sessionId],
  );
  if (fresh.length === 0) {
    throw new HttpError(400, "Your password is required (or sign in with an email code first)");
  }
}

export async function changePassword(session: SessionInfo, body: Record<string, unknown>): Promise<{ signed_out_others: number }> {
  const next = checkNewPassword(body.new_password);
  const found = await rows(query, "SELECT password_hash FROM users WHERE id = ?", [session.userId]);
  if (found.length === 0) throw new HttpError(401, "Signed out");
  await confirmIdentity(session, body.current_password, found[0].password_hash);
  await query("UPDATE users SET password_hash = ? WHERE id = ?", [hashPassword(next), session.userId]);
  // A new password signs out every other device: if the old one leaked, its sessions end too.
  return { signed_out_others: await signOutAll(session.userId, session.sessionId) };
}

export async function me(userId: string): Promise<Row> {
  const found = await rows(query, "SELECT id, email, created_at, last_login_at FROM users WHERE id = ?", [userId]);
  if (found.length === 0) throw new HttpError(401, "Signed out");
  return found[0];
}

// ------------------------------------------------------------ email sign-in code

export function options(): { registration: boolean; email_code: boolean } {
  return { registration: config.authAllowRegistration, email_code: config.mailProvider !== "" && mailConfigured() };
}

/**
 * Emails a sign-in code to an existing account. Answers the same whether or not the email has
 * an account (and when a code was sent moments ago), so it cannot be used to find accounts.
 */
export async function requestCode(body: Record<string, unknown>): Promise<void> {
  if (!options().email_code) throw new HttpError(503, "Email sign-in is not set up on this server");
  const email = normaliseEmail(body.email);
  const users = await rows(query, "SELECT id FROM users WHERE email = ?", [email]);
  if (users.length === 0) return;
  const userId = String(users[0].id);
  const recent = await rows(
    query,
    `SELECT COUNT(*) AS n, COALESCE(MAX(created_at > NOW(3) - INTERVAL ${CODE_RESEND_SECONDS} SECOND), 0) AS just_sent FROM auth_login_codes WHERE user_id = ? AND created_at > NOW(3) - INTERVAL 1 HOUR`,
    [userId],
  );
  if (Number(recent[0]?.just_sent ?? 0) === 1 || Number(recent[0]?.n ?? 0) >= CODES_PER_HOUR) return;
  const code = newLoginCode();
  // A new code replaces any earlier one still waiting.
  await query("UPDATE auth_login_codes SET used_at = NOW(3) WHERE user_id = ? AND used_at IS NULL", [userId]);
  await query(`INSERT INTO auth_login_codes (user_id, code_hash, expires_at) VALUES (?, ?, NOW(3) + INTERVAL ${CODE_MINUTES} MINUTE)`, [
    userId,
    sha256Hex(userId + ":" + code),
  ]);
  await query("DELETE FROM auth_login_codes WHERE created_at < NOW(3) - INTERVAL 1 DAY", []);
  try {
    await sendLoginCode(email, code);
  } catch (err) {
    console.error("[auth] sending a sign-in code failed:", err);
    throw new HttpError(502, "The email could not be sent. Try again later.");
  }
}

export async function verifyCode(body: Record<string, unknown>): Promise<SignedIn> {
  const email = normaliseEmail(body.email);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  await guard(email);
  const users = await rows(query, "SELECT id FROM users WHERE email = ?", [email]);
  const userId = users.length > 0 ? String(users[0].id) : "";
  const pending =
    userId === ""
      ? []
      : await rows(
          query,
          "SELECT id, code_hash, attempts FROM auth_login_codes WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW(3) ORDER BY id DESC LIMIT 1",
          [userId],
        );
  let ok = false;
  if (pending.length > 0 && Number(pending[0].attempts) < CODE_MAX_ATTEMPTS) {
    const row = pending[0];
    if (sha256Hex(userId + ":" + code) === String(row.code_hash)) {
      // used_at IS NULL in the WHERE makes the code single-use even if two requests race.
      const used = (await query("UPDATE auth_login_codes SET used_at = NOW(3) WHERE id = ? AND used_at IS NULL", [row.id])) as { affectedRows: number };
      ok = used.affectedRows === 1;
    } else {
      await query("UPDATE auth_login_codes SET attempts = attempts + 1 WHERE id = ?", [row.id]);
    }
  }
  if (!ok) {
    await recordFailure(email);
    throw new HttpError(401, "The code is wrong or has expired");
  }
  await clearFailures(email);
  const token = (await transaction((q) => openSession(q, userId, "otp", device(body.device)))) as string;
  return { token, user: { id: userId, email } };
}

// ------------------------------------------------------------ delete account

/** Tables that are not one user's data: the account and credential tables, and the shared nisab rates. */
function isUserData(name: string): boolean {
  return name !== "users" && name.indexOf("auth_") !== 0 && name.indexOf("nisab_") !== 0;
}

/**
 * Removes the account and everything it owns (every data table, receipt and vault files included, sessions, codes,
 * sign-in failures) in one transaction. Needs the password, or a session opened with an email code a moment ago.
 * Returns the number of data rows removed per table that held any.
 */
export async function deleteAccount(session: SessionInfo, body: Record<string, unknown>): Promise<{ deleted: Record<string, number> }> {
  const found = await rows(query, "SELECT email, password_hash FROM users WHERE id = ?", [session.userId]);
  if (found.length === 0) throw new HttpError(401, "Signed out");
  await confirmIdentity(session, body.password, found[0].password_hash);
  const email = String(found[0].email);
  const fileKeys = (await query(
    "SELECT storage_key FROM receipt_attachments WHERE user_id = ? AND storage_key IS NOT NULL UNION ALL SELECT storage_key FROM vault_documents WHERE user_id = ? AND storage_key IS NOT NULL",
    [session.userId, session.userId],
  )) as Row[];
  const deleted = (await transaction(async (q) => {
    const counts: Record<string, number> = {};
    for (const t of allTables) {
      if (!isUserData(t.name)) continue;
      const r = (await q("DELETE FROM ?? WHERE user_id = ?", [t.name, session.userId])) as { affectedRows: number };
      if (r.affectedRows > 0) counts[t.name] = r.affectedRows;
    }
    await q("DELETE FROM auth_sessions WHERE user_id = ?", [session.userId]);
    await q("DELETE FROM auth_login_codes WHERE user_id = ?", [session.userId]);
    await q("DELETE FROM auth_failures WHERE email = ?", [email]);
    await q("DELETE FROM users WHERE id = ?", [session.userId]);
    return counts;
  })) as Record<string, number>;
  for (const k of fileKeys) deleteObject(k.storage_key as string);
  return { deleted };
}
