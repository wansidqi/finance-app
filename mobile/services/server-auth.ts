import { serverPost } from "@/local/server-api";
import { clearServerSession, getServerSession, setServerSession } from "@/local/server-session";
import { getCachedSeeded } from "@/local/seed-state-cache";
import { pendingOutboxCount } from "@/local/sync-outbox";
import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";
import { unregisterThisDevice } from "./device-registration";
import { ensureGoogleConfigured } from "./google-drive-client";
import { pruneLocalUserData } from "./server-export";

/**
 * Sign-in to the data server (Server mode only), with Google: the native Google sign-in
 * returns an ID token, the server exchanges it for a session key, and the key is stored
 * via local/server-session.ts; every later request sends it.
 */

interface SignedIn {
  token: string;
  user: { id: string; email: string };
}

async function keep(r: SignedIn): Promise<SignedIn> {
  await setServerSession({ token: r.token, userId: r.user.id, email: r.user.email });
  return r;
}

/** Interactive Google sign-in, extracting the ID token the server verifies. */
async function interactiveGoogleIdToken(): Promise<string> {
  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) {
    throw new Error("Google sign-in was cancelled.");
  }
  const idToken = response.data.idToken;
  if (!idToken) throw new Error("Google sign-in did not return an ID token.");
  return idToken;
}

/**
 * An ID token for the Google account this phone already signed in with (Drive backup
 * uses the same native sign-in), silently where possible; otherwise the interactive
 * picker. The Drive scope configured alongside is additive — sign-in still returns
 * the ID token, and Drive keeps working on the same account.
 */
async function googleIdToken(): Promise<string> {
  ensureGoogleConfigured();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  if (GoogleSignin.hasPreviousSignIn()) {
    try {
      const silent = await GoogleSignin.signInSilently();
      if (silent.type === "success" && silent.data.idToken) return silent.data.idToken;
    } catch {
      // No usable silent sign-in — fall through to the interactive picker.
    }
  }
  return interactiveGoogleIdToken();
}

export async function signInWithGoogle(): Promise<void> {
  const idToken = await googleIdToken();
  await keep(await serverPost<SignedIn>("/api/auth/google", { idToken }));
}

/**
 * Ends the session on the server, then forgets it here. Forgets it here even when the server
 * cannot be reached, so signing out always works on the phone.
 *
 * Afterwards, a seeded install whose offline queue is empty also prunes this
 * phone's local copy of the account's data (pruneLocalUserData in
 * ./server-export) — nothing unsent is lost: with pending ops, or when the
 * account was never seeded (its data on this phone is the only copy), the
 * local data stays put. Pruning never fails the sign-out.
 */
export async function signOut(): Promise<void> {
  // Capture before anything can clear the session (the logout call itself
  // drops it on a 401). The seeded cache is enough — sign-out must work
  // offline, so no seed-state fetch here. No import cycle: ./server-export
  // (and its sync-outbox/server-import chain) never imports this module.
  const outgoing = getServerSession();
  const wasSeeded = outgoing ? (await getCachedSeeded().catch(() => null)) === true : false;
  if (outgoing) await serverPost("/api/auth/logout").catch(() => {});
  // Unregister this device from the reminder-notification owner election
  // (best-effort, already swallows errors) — deliberately after the logout
  // post and before clearServerSession: it still needs the Bearer session
  // to authenticate, and keeping logout first preserves the existing
  // request order. It also runs before the prune below, but the prune is
  // purely local, so their relative order does not matter.
  if (outgoing) await unregisterThisDevice().catch(() => {});
  await clearServerSession();
  // Forget the native Google account too, so the next sign-in shows the picker
  // (and a different account can be chosen). Never fails the sign-out.
  await GoogleSignin.signOut().catch(() => {});
  if (outgoing && wasSeeded) {
    try {
      // Total pending count (this account's stamped rows and legacy NULLs alike).
      if ((await pendingOutboxCount().catch(() => 1)) === 0) await pruneLocalUserData(null);
    } catch (err) {
      console.warn("Sign-out prune failed; local data kept.", err);
    }
  }
}

export async function signOutOtherDevices(): Promise<number> {
  return (await serverPost<{ signed_out: number }>("/api/auth/logout-others")).signed_out;
}

/**
 * Deletes the account and everything it owns on the server (data, receipts, documents, sign-ins), then signs out here.
 * A fresh interactive Google sign-in mints the ID token that authorises the deletion, so a
 * stale native sign-in cannot delete the account. This phone's own data is not touched.
 * The key is cleared only once the server has confirmed: a failed attempt leaves the phone signed in.
 */
export async function deleteAccount(): Promise<void> {
  ensureGoogleConfigured();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const idToken = await interactiveGoogleIdToken();
  await serverPost("/api/auth/delete-account", { idToken });
  await clearServerSession();
  await GoogleSignin.signOut().catch(() => {});
}
