import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as goalsService from "./goals.service";

function found<T>(row: T | null): T {
  if (row === null) throw new HttpError(404, "goals not found");
  return row;
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await goalsService.list(currentUserId(ctx)));
}

export async function sourceOptions(ctx: Ctx): Promise<Result> {
  return json(await goalsService.sourceOptions(currentUserId(ctx), null));
}

export async function sourceOptionsFor(ctx: Ctx): Promise<Result> {
  return json(await goalsService.sourceOptions(currentUserId(ctx), parseId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  return json(found(await goalsService.getById(currentUserId(ctx), parseId(ctx))));
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await goalsService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  return json(found(await goalsService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx))));
}

export async function remove(ctx: Ctx): Promise<Result> {
  await goalsService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function complete(ctx: Ctx): Promise<Result> {
  return json(found(await goalsService.complete(currentUserId(ctx), parseId(ctx))));
}

export async function reopen(ctx: Ctx): Promise<Result> {
  return json(found(await goalsService.reopen(currentUserId(ctx), parseId(ctx))));
}

export async function move(ctx: Ctx): Promise<Result> {
  return json(await goalsService.move(currentUserId(ctx), parseId(ctx), parseBody(ctx)));
}
