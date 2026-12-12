import { clearServerSession, setServerSession } from "./server-session";

/**
 * Live suites run against a throwaway server process. Auth is Google-only now,
 * and a jest process cannot mint a real Google ID token, so live suites take a
 * pre-minted session from the environment instead of registering:
 *
 *   LIVE_SESSION_TOKEN / LIVE_USER_ID / LIVE_USER_EMAIL
 *
 * Mint one by signing in once via the dev app against the throwaway server
 * (its session token is valid for 90 days). Without these the live suites
 * fail loudly here rather than silently hitting the removed /auth/register.
 */
export async function registerLiveUser(base: string | undefined, tag: string): Promise<string> {
  if (!base) throw new Error("LIVE_SERVER_URL is not set");
  const token = process.env.LIVE_SESSION_TOKEN;
  const userId = process.env.LIVE_USER_ID;
  const email = process.env.LIVE_USER_EMAIL;
  if (!token || !userId || !email) {
    throw new Error(
      "Live suites need a Google-signed-in session for this server: set LIVE_SESSION_TOKEN, LIVE_USER_ID and LIVE_USER_EMAIL " +
        "(sign in once via the dev app against the throwaway server and reuse its session). Password registration no longer exists.",
    );
  }
  await setServerSession({ token, userId, email });
  return userId;
}

export async function clearLiveUser(): Promise<void> {
  await clearServerSession();
}
