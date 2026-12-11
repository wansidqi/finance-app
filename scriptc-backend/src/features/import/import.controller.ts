import { currentUserId } from "../../shared/auth";
import { json, parseBody } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as importService from "./import.service";

export async function run(ctx: Ctx): Promise<Result> {
  return json(await importService.importData(currentUserId(ctx), parseBody(ctx)));
}

export async function seedState(ctx: Ctx): Promise<Result> {
  return json(await importService.seedState(currentUserId(ctx)));
}

export async function activate(ctx: Ctx): Promise<Result> {
  // No body to parse: {} and an empty body are both fine, anything sent is ignored.
  return json(await importService.activateAccount(currentUserId(ctx)));
}

export async function devResetAll(ctx: Ctx): Promise<Result> {
  return json(await importService.devResetAll(currentUserId(ctx), ctx.headers["x-dev-reset-secret"]));
}

export async function devResetFlag(ctx: Ctx): Promise<Result> {
  return json(await importService.devResetFlag(currentUserId(ctx), ctx.headers["x-dev-reset-secret"]));
}
