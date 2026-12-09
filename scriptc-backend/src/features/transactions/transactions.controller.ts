import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as transactionsService from "./transactions.service";

export async function list(ctx: Ctx): Promise<Result> {
  return json(await transactionsService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await transactionsService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "transactions not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  // TODO: validate body for transactions (unknown keys are already dropped by the service layer)
  return json(await transactionsService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await transactionsService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "transactions not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await transactionsService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
