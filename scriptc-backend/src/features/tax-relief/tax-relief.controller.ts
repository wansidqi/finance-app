import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as taxReliefService from "./tax-relief.service";

export async function list(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await taxReliefService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "tax-relief not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  // TODO: validate body for tax-relief (unknown keys are already dropped by the service layer)
  return json(await taxReliefService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await taxReliefService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "tax-relief not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await taxReliefService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
