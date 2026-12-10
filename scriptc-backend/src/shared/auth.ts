import { config } from "./config";
import { HttpError } from "./errors";
import { json, Router } from "./http";
import type { Ctx, Handler, Result } from "./http";
import { authenticate } from "../features/auth/auth.service";

/**
 * The signed-in user of a request that went through requireUser. Every data route is
 * wrapped (see routes/index.ts), so reaching here without one is a wiring bug: 401, never
 * a default user.
 */
export function currentUserId(ctx: Ctx): string {
  if (ctx.auth === undefined) throw new HttpError(401, "Sign in required");
  return ctx.auth.userId;
}

function bearer(ctx: Ctx): string | null {
  const h = ctx.headers["authorization"];
  if (h === undefined) return null;
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

/** Wraps a handler: a valid session key (Authorization: Bearer ...) is required. */
export function requireUser(next: Handler): Handler {
  return async (ctx: Ctx): Promise<Result> => {
    const token = bearer(ctx);
    if (token === null && config.authDevUserHeader) {
      // Development only (AUTH_DEV_USER_HEADER=1): seed scripts and live tests act as a named user.
      const dev = ctx.headers["x-user-id"];
      if (dev !== undefined && dev !== "") {
        ctx.auth = { userId: dev, sessionId: null, method: "dev" };
        return next(ctx);
      }
    }
    const session = token === null ? null : await authenticate(token);
    if (session === null) return json({ error: token === null ? "Sign in required" : "Session expired. Sign in again." }, 401);
    ctx.auth = { userId: session.userId, sessionId: session.sessionId, method: session.method };
    return next(ctx);
  };
}

/** A copy of router with every route behind requireUser. */
export function protect(router: Router): Router {
  const out = new Router();
  for (const r of router.routes) out.routes.push({ method: r.method, segments: r.segments, handler: requireUser(r.handler) });
  return out;
}
