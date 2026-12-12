import { checkServer, getServerUrl, SUPPORTED_API_VERSION } from "./data-source";

/**
 * Startup version check, advisory only (phase 1): probes GET /health and records
 * whether this build is still new enough for the server. An older server that
 * advertises no versions is compatible by definition; an unreachable server
 * keeps the last known state (offline must not flap the banner). Nothing is
 * blocked here — the banner in components/offline-banner.tsx tells the user to
 * update, and the server keeps serving this build until a breaking change
 * raises min_client_api_version past SUPPORTED_API_VERSION.
 */
export interface ApiVersionState {
  incompatible: boolean;
  apiVersion: number | null;
  minClientApiVersion: number | null;
}

let state: ApiVersionState = { incompatible: false, apiVersion: null, minClientApiVersion: null };
const listeners = new Set<() => void>();

function setState(next: ApiVersionState): void {
  if (
    next.incompatible === state.incompatible &&
    next.apiVersion === state.apiVersion &&
    next.minClientApiVersion === state.minClientApiVersion
  ) {
    return;
  }
  state = next;
  listeners.forEach((fn) => fn());
}

export function getApiVersionState(): ApiVersionState {
  return state;
}

export function subscribeApiVersion(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Probes the server once. Resolves to "compatible" (false = this build is too old). Never throws. */
export async function checkApiVersion(): Promise<boolean> {
  try {
    const base = await getServerUrl();
    if (!base) return !state.incompatible;
    const check = await checkServer(base);
    if (check.minClientApiVersion !== null) {
      setState({
        incompatible: check.minClientApiVersion > SUPPORTED_API_VERSION,
        apiVersion: check.apiVersion,
        minClientApiVersion: check.minClientApiVersion,
      });
    } else if (check.ok) {
      setState({ incompatible: false, apiVersion: check.apiVersion, minClientApiVersion: null });
    }
    // Unreachable: keep the last known state.
  } catch {
    // keep the last known state
  }
  return !state.incompatible;
}
