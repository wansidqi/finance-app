import { serverPost } from "@/local/server-api";
import { clearServerSession, getServerSession, setServerSession } from "@/local/server-session";
import { getCachedSeeded } from "@/local/seed-state-cache";
import { isOfflineError } from "@/local/remote/offline";
import { flushSyncOutbox, listFailedOps, pendingOutboxCount } from "@/local/sync-outbox";
import { GoogleSignin, isSuccessResponse } from "@/platform/google-signin";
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
 * the ID token, and Drive keeps working on the same account. `explicit` (an
 * actual tap on the sign-in button) skips the silent attempt so the account
 * picker always shows — after a sign-out the previous account must never be
 * silently re-selected.
 */
async function googleIdToken(explicit = false): Promise<string> {
  ensureGoogleConfigured();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  if (!explicit && GoogleSignin.hasPreviousSignIn()) {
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
  const idToken = await googleIdToken(true);
  await keep(await serverPost<SignedIn>("/api/auth/google", { idToken }));
}

/**
 * Ends the session on the server, then forgets it here.
 *
 * Guard against losing queued offline work: pending outbox ops flush first;
 * if they still haven't reached the server because it is unreachable, the
 * sign-out is REFUSED (throws, session kept) — signing out now would strand
 * those ops (an account switch wipes the previous account's queue). With an
 * empty queue, signing out always works even offline.
 *
 * Afterwards, a seeded install whose queue is empty AND whose logout the
 * server confirmed also prunes this phone's local copy of the account's data
 * (pruneLocalUserData in ./server-export) — nothing unsent is lost: with
 * pending/failed ops, when the account was never seeded (its data on this
 * phone is the only copy), or when the server never confirmed the logout,
 * the local data stays put behind the sign-in gate. Pruning never fails the
 * sign-out itself.
 */
export async function signOut(): Promise<void> {
  // Capture before anything can clear the session (the logout call itself
  // drops it on a 401). The seeded cache is enough — no seed-state fetch here.
  // No import cycle: ./server-export (and its sync-outbox/server-import chain)
  // never imports this module.
  const outgoing = getServerSession();
  const wasSeeded = outgoing ? (await getCachedSeeded().catch(() => null)) === true : false;
  let pending = outgoing ? await pendingOutboxCount().catch(() => 0) : 0;
  if (pending > 0) {
    // Last chance to sync before deciding: online this empties the queue and
    // sign-out proceeds; offline it changes nothing and the guard fires below.
    await flushSyncOutbox().catch(() => {});
    pending = await pendingOutboxCount().catch(() => pending);
  }
  let serverConfirmed = false;
  if (outgoing) {
    try {
      await serverPost("/api/auth/logout");
      serverConfirmed = true;
    } catch (err) {
      if (pending > 0 && isOfflineError(err)) {
        throw new Error(
          `${pending} change${pending === 1 ? " hasn't" : "s haven't"} synced yet. Reconnect to sync before signing out — switching accounts now would lose ${pending === 1 ? "it" : "them"}.`,
        );
      }
      // Any other logout failure (e.g. a 401: the session is already dead
      // server-side) still signs out locally, as before.
    }
  }
  // Forget the native Google account BEFORE clearing the stored session, so
  // the sign-in gate (which appears as soon as the session clears) can never
  // race the native clear and silently re-select the previous account on the
  // next login. Retried once; a still-failing native sign-out must not block
  // sign-out (the explicit picker on the next login covers the residue).
  try {
    await GoogleSignin.signOut();
  } catch {
    await GoogleSignin.signOut().catch(() => {});
  }
  await clearServerSession();
  if (outgoing && wasSeeded && serverConfirmed) {
    try {
      const failed = (await listFailedOps().catch(() => [])).length;
      if (pending === 0 && failed === 0) await pruneLocalUserData(null);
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
