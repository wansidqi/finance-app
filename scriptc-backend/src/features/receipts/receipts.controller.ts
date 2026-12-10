import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as receiptsService from "./receipts.service";

export async function forTransaction(ctx: Ctx): Promise<Result> {
  return json(await receiptsService.forTransaction(currentUserId(ctx), parseId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await receiptsService.getById(currentUserId(ctx), parseId(ctx));
  if (row === null) throw new HttpError(404, "receipt not found");
  return json(row);
}

export async function add(ctx: Ctx): Promise<Result> {
  return json(await receiptsService.add(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function removeForTransaction(ctx: Ctx): Promise<Result> {
  return json({ deleted: await receiptsService.removeForTransaction(currentUserId(ctx), parseId(ctx)) });
}

export async function remove(ctx: Ctx): Promise<Result> {
  await receiptsService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
