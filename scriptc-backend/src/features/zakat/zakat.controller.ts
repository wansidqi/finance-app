import { currentUserId } from "../../shared/auth";
import { json, parseBody } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as zakatService from "./zakat.service";

// The client names its state in `X-State` (a MalaysiaStateKey); there is no GPS on the server.
export async function list(ctx: Ctx): Promise<Result> {
  return json(await zakatService.getAllCategories(currentUserId(ctx), ctx.headers["x-state"], Date.now()));
}

export async function upsertTracker(ctx: Ctx): Promise<Result> {
  return json(await zakatService.upsertTracker(currentUserId(ctx), parseBody(ctx)));
}

export async function setHaulStart(ctx: Ctx): Promise<Result> {
  return json(await zakatService.setHaulStart(currentUserId(ctx), parseBody(ctx)));
}
