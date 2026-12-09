import { config } from "../config";
import { json } from "../http";
import type { Ctx, Handler, Result } from "../http";

/**
 * Wraps an admin-only handler with a shared-secret bearer-token check
 * (ADMIN_REFRESH_SECRET). Cross-cutting, so it lives in shared/ and any later
 * admin-only route reuses it.
 */
export function requireAdminSecret(next: Handler): Handler {
  return async (ctx: Ctx): Promise<Result> => {
    const auth = ctx.headers["authorization"];
    if (config.adminRefreshSecret === "" || auth !== `Bearer ${config.adminRefreshSecret}`) {
      return json({ ran: false, reason: "unauthorized" }, 401);
    }
    return next(ctx);
  };
}
