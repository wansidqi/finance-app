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
