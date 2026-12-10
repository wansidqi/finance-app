import * as SecureStore from "expo-secure-store";

/**
 * The data server account this phone is signed in to (Server mode only; This phone mode never
 * needs an account). The session key is kept in secure storage, never in the database, so a
 * Drive backup or restore never carries it. Mirrored in memory so requests can read it without
 * awaiting; `initServerSession()` loads it once at startup.
 */
export interface ServerSession {
  token: string;
  userId: string;
  email: string;
}

const SESSION_KEY = "data_server_session";

let current: ServerSession | null = null;
const listeners = new Set<(s: ServerSession | null) => void>();

function parse(raw: string | null): ServerSession | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return typeof v?.token === "string" && typeof v?.userId === "string" && typeof v?.email === "string" ? v : null;
  } catch {
    return null;
  }
}

export async function initServerSession(): Promise<ServerSession | null> {
  current = parse(await SecureStore.getItemAsync(SESSION_KEY));
  return current;
}

export function getServerSession(): ServerSession | null {
  return current;
}

export async function setServerSession(session: ServerSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  current = session;
  for (const fn of [...listeners]) fn(current);
}

/** Forgets the key on this phone (the server is told separately, by signOut). */
export async function clearServerSession(): Promise<void> {
  const had = current !== null;
  current = null;
  await SecureStore.deleteItemAsync(SESSION_KEY);
  if (had) for (const fn of [...listeners]) fn(null);
}

/** Subscribe to sign-in / sign-out. Returns the unsubscribe. */
export function onServerSessionChange(fn: (s: ServerSession | null) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
