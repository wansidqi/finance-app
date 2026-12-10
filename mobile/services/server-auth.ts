import { serverGet, serverPost } from "@/local/server-api";
import { clearServerSession, getServerSession, setServerSession } from "@/local/server-session";
import { Platform } from "react-native";

/**
 * Sign-in to the data server (Server mode only). Email + password, or a one-time code sent by
 * email for signing in without the password. Each success stores the session key via
 * local/server-session.ts; every later request sends it.
 */

interface SignedIn {
  token: string;
  user: { id: string; email: string };
}

export interface AuthOptions {
  /** Whether this server lets new accounts be created. */
  registration: boolean;
  /** Whether this server can email sign-in codes. */
  email_code: boolean;
}

const DEVICE = `${Platform.OS} phone`;

async function keep(r: SignedIn): Promise<SignedIn> {
  await setServerSession({ token: r.token, userId: r.user.id, email: r.user.email });
  return r;
}

export function getAuthOptions(): Promise<AuthOptions> {
  return serverGet<AuthOptions>("/api/auth/options");
}

export async function register(email: string, password: string): Promise<void> {
  await keep(await serverPost<SignedIn>("/api/auth/register", { email, password, device: DEVICE }));
}

export async function signIn(email: string, password: string): Promise<void> {
  await keep(await serverPost<SignedIn>("/api/auth/login", { email, password, device: DEVICE }));
}

/** Asks for a code. The server answers the same whether or not the email has an account. */
export async function requestSignInCode(email: string): Promise<void> {
  await serverPost("/api/auth/code", { email });
}

export async function signInWithCode(email: string, code: string): Promise<void> {
  await keep(await serverPost<SignedIn>("/api/auth/code/verify", { email, code, device: DEVICE }));
}

/**
 * Ends the session on the server, then forgets it here. Forgets it here even when the server
 * cannot be reached, so signing out always works on the phone.
 */
export async function signOut(): Promise<void> {
  if (getServerSession()) await serverPost("/api/auth/logout").catch(() => {});
  await clearServerSession();
}

export async function signOutOtherDevices(): Promise<number> {
  return (await serverPost<{ signed_out: number }>("/api/auth/logout-others")).signed_out;
}

/**
 * Sets a new password. currentPassword may be left empty only shortly after signing in with an
 * email code (the "forgot password" path). Other devices are signed out.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await serverPost("/api/auth/password", {
    ...(currentPassword ? { current_password: currentPassword } : {}),
    new_password: newPassword,
  });
}

/**
 * Deletes the account and everything it owns on the server (data, receipts, documents, sign-ins), then signs out here.
 * password may be left empty only shortly after signing in with an email code. This phone's own data is not touched.
 * The key is cleared only once the server has confirmed: a failed attempt leaves the phone signed in.
 */
export async function deleteAccount(password: string): Promise<void> {
  await serverPost("/api/auth/delete-account", password ? { password } : {});
  await clearServerSession();
}
