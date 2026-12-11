import { SUPPORTED_API_VERSION } from "./data-source";
import { clearServerSession, setServerSession } from "./server-session";

/**
 * Live suites sign in like the app does: register a fresh account against the
 * throwaway test server and store its session. (There is no header-trust bypass
 * anymore; tests must not touch seeded/demo accounts.)
 */
export async function registerLiveUser(base: string | undefined, tag: string): Promise<string> {
  if (!base) throw new Error("LIVE_SERVER_URL is not set");
  const email = `${tag}-${Date.now()}@example.com`;
  const resp = await fetch(base.replace(/\/+$/, "") + "/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-version": String(SUPPORTED_API_VERSION) },
    body: JSON.stringify({ email, password: "password123" }),
  });
  if (!resp.ok) throw new Error(`live register failed (${resp.status}): ${await resp.text()}`);
  const body = (await resp.json()) as { token: string; user: { id: string } };
  await setServerSession({ token: body.token, userId: body.user.id, email });
  return body.user.id;
}

export async function clearLiveUser(): Promise<void> {
  await clearServerSession();
}
