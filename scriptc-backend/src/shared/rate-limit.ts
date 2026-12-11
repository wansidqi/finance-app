// Fixed-window rate limiter, in memory, keyed by client address. Returns 0 when
// the hit is allowed, otherwise the seconds until the window resets.

interface Window {
  start: number;
  count: number;
}

export class RateLimiter {
  windows: Map<string, Window> = new Map<string, Window>();

  constructor(
    readonly maxPerWindow: number,
    readonly windowMs: number,
  ) {}

  hit(key: string, now: number): number {
    const w = this.windows.get(key);
    if (w === undefined || now >= w.start + this.windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return 0;
    }
    if (w.count < this.maxPerWindow) {
      w.count++;
      return 0;
    }
    return Math.max(1, Math.ceil((w.start + this.windowMs - now) / 1000));
  }
}

export interface ClientAddressRequest {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string } | null;
}

/**
 * Client address for rate limiting. With TRUST_PROXY the last x-forwarded-for
 * entry is used (the one the proxy appended; earlier ones are client-supplied
 * and ignored). Never trust it when the port is reachable directly.
 */
export function clientAddress(req: ClientAddressRequest, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    const value = Array.isArray(forwarded) ? forwarded[forwarded.length - 1] : forwarded;
    if (typeof value === "string") {
      const parts = value.split(",");
      const last = parts[parts.length - 1].trim();
      if (last !== "") return last;
    }
  }
  return req.socket?.remoteAddress ?? "unknown";
}
