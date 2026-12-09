import type { Ctx } from "./http";

// TODO: replace with real auth (token -> user id). There is no auth system yet;
// the mobile app has no accounts, so this is a placeholder.
export function currentUserId(ctx: Ctx): string {
  const header = ctx.headers["x-user-id"];
  return header !== undefined && header.length > 0 ? header : "dev-user";
}
