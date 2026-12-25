import { query, transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import type { Row } from "../../shared/crud";
import { config } from "../../shared/config";
import { HttpError } from "../../shared/errors";
import { allTables } from "../../shared/schema";
import { deleteObject } from "../../shared/storage";
import { newSessionToken, newUserId, sha256Hex } from "./auth.crypto";

// Sessions last 90 days from their last use. last_used_at/expires_at are written at most once
// an hour per session, so a busy phone does not turn every read into a write.
const SESSION_DAYS = 90;

// "password" and "otp" are legacy values left in auth_sessions by rows opened before
// Google sign-in; authenticate() still maps them so existing sessions keep working.
export type AuthMethod = "google" | "password" | "otp";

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

function device(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 255) : null;
}

function sessionMethod(value: unknown): AuthMethod {
  if (value === "google") return "google";
  if (value === "otp") return "otp";
  return "password";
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
  return { userId: String(s.user_id), sessionId: Number(s.id), method: sessionMethod(s.method) };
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

// --------------------------------------------------------------- google sign-in

export interface GoogleIdentity {
  sub: string;
  email: string;
}

const INVALID_GOOGLE_TOKEN = "Invalid Google sign-in token";

function invalidGoogleToken(): HttpError {
  return new HttpError(401, INVALID_GOOGLE_TOKEN);
}

/**
 * Verifies a Google ID token against Google's tokeninfo endpoint and returns the
 * identity it proves. Every failure (non-200, unparseable body, wrong audience or
 * issuer, expired, unverified email) is the same 401, so the answer never says
 * which check failed. No auth_failures throttling here: token verification is the
 * gate, and there is no guessable secret to brute-force (the /api/auth rate limit
 * in shared/http.ts still applies to this route).
 */
export async function verifyGoogleIdToken(idToken: unknown): Promise<GoogleIdentity> {
  if (config.googleClientId === "") throw new HttpError(503, "Google sign-in is not configured");
  if (typeof idToken !== "string" || idToken === "") throw invalidGoogleToken();
  let resp: Response;
  try {
    resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  } catch {
    throw invalidGoogleToken();
  }
  if (!resp.ok) throw invalidGoogleToken();
  let data: unknown;
  try {
    data = await resp.json();
  } catch {
    throw invalidGoogleToken();
  }
  if (typeof data !== "object" || data === null) throw invalidGoogleToken();
  const claims = data as Record<string, unknown>;
  if (claims.aud !== config.googleClientId) throw invalidGoogleToken();
  if (claims.iss !== "accounts.google.com" && claims.iss !== "https://accounts.google.com") throw invalidGoogleToken();
  const exp = Number(claims.exp);
  if (!Number.isFinite(exp) || exp <= Date.now() / 1000) throw invalidGoogleToken();
  if (claims.email_verified !== true && claims.email_verified !== "true") throw invalidGoogleToken();
  if (typeof claims.sub !== "string" || claims.sub === "") throw invalidGoogleToken();
  let email: string;
  try {
    email = normaliseEmail(claims.email);
  } catch {
    throw invalidGoogleToken();
  }
  return { sub: claims.sub, email };
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: number }).code === 1062;
}

/** Opens a "google" session for a verified identity, linking or creating the account. */
export async function signInWithGoogle(body: Record<string, unknown>): Promise<SignedIn> {
  const { sub, email } = await verifyGoogleIdToken(body.idToken);
  const deviceName = device(body.device);

  // (Re-)lookup after a lost race against the unique keys below.
  async function findAccount(): Promise<{ id: string; email: string } | null> {
    const bySub = await rows(query, "SELECT id, email FROM users WHERE google_sub = ?", [sub]);
    if (bySub.length > 0) return { id: String(bySub[0].id), email: String(bySub[0].email) };
    const byEmail = await rows(query, "SELECT id, email FROM users WHERE email = ?", [email]);
    if (byEmail.length > 0) return { id: String(byEmail[0].id), email: String(byEmail[0].email) };
    return null;
  }

  const existing = await findAccount();
  if (existing !== null) {
    // A verified Google email proves ownership of the account with that email, so
    // link this Google subject to it (a legacy password account gets its first
    // google_sub here; password_hash is left as-is and simply unused).
    try {
      const token = (await transaction(async (q) => {
        await q("UPDATE users SET google_sub = ? WHERE id = ?", [sub, existing.id]);
        return openSession(q, existing.id, "google", deviceName);
      })) as string;
      return { token, user: existing };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const raced = await findAccount();
      if (raced === null) throw new HttpError(409, "An account with this email already exists");
      const token = (await transaction((q) => openSession(q, raced.id, "google", deviceName))) as string;
      return { token, user: raced };
    }
  }

  const id = newUserId();
  try {
    const token = (await transaction(async (q) => {
      await q("INSERT INTO users (id, email, password_hash, google_sub) VALUES (?, ?, NULL, ?)", [id, email, sub]);
      return openSession(q, id, "google", deviceName);
    })) as string;
    return { token, user: { id, email } };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const raced = await findAccount();
    if (raced === null) throw new HttpError(409, "An account with this email already exists");
    const token = (await transaction((q) => openSession(q, raced.id, "google", deviceName))) as string;
    return { token, user: raced };
  }
}

export async function me(userId: string): Promise<Row> {
  const found = await rows(query, "SELECT id, email, created_at, last_login_at FROM users WHERE id = ?", [userId]);
  if (found.length === 0) throw new HttpError(401, "Signed out");
  return found[0];
}

export function options(): { google: boolean; registration: boolean; email_code: boolean } {
  return { google: config.googleClientId !== "", registration: config.authAllowRegistration, email_code: false };
}

// ------------------------------------------------------------ delete account

/** Tables that are not one user's data: the account and credential tables, and the shared nisab rates. */
function isUserData(name: string): boolean {
  return name !== "users" && name.indexOf("auth_") !== 0 && name.indexOf("nisab_") !== 0;
}

/**
 * Removes the account and everything it owns (every data table, receipt and vault files included, sessions, codes,
 * sign-in failures) in one transaction. Needs a Google ID token whose subject or verified email matches this
 * account, so a stolen session key alone cannot delete the account.
 * Returns the number of data rows removed per table that held any.
 */
export async function deleteAccount(session: SessionInfo, body: Record<string, unknown>): Promise<{ deleted: Record<string, number> }> {
  const verified = await verifyGoogleIdToken(body.idToken);
  const found = await rows(query, "SELECT email, google_sub FROM users WHERE id = ?", [session.userId]);
  if (found.length === 0) throw new HttpError(401, "Signed out");
  const storedSub = typeof found[0].google_sub === "string" && found[0].google_sub !== "" ? found[0].google_sub : null;
  const subMatches = storedSub !== null && verified.sub === storedSub;
  const emailMatches = verified.email === String(found[0].email).trim().toLowerCase();
  if (!subMatches && !emailMatches) throw new HttpError(403, "This Google sign-in does not match the account");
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
  for (const k of fileKeys) await deleteObject(k.storage_key as string);
  return { deleted };
}
