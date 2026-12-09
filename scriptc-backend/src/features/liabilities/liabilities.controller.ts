import { HttpError } from "../../shared/errors";
import { readInt } from "../../shared/validate";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as liabilitiesService from "./liabilities.service";

export async function listLiabilityPayments(ctx: Ctx): Promise<Result> {
  return json(await liabilitiesService.listLiabilityPayments(currentUserId(ctx)));
}

export async function getByIdLiabilityPayments(ctx: Ctx): Promise<Result> {
  const row = await liabilitiesService.getByIdLiabilityPayments(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "liability_payments not found");
  return json(row);
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await liabilitiesService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await liabilitiesService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "liabilities not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await liabilitiesService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await liabilitiesService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "liabilities not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await liabilitiesService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function pay(ctx: Ctx): Promise<Result> {
  const row = await liabilitiesService.pay(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "liabilities not found");
  return json(row, 201);
}

// Counting an existing expense toward a commitment (an expense entered or captured without Pay now).
export async function applyMatch(ctx: Ctx): Promise<Result> {
  const body = parseBody(ctx);
  const txn = readInt(body, "transaction_id");
  const liability = readInt(body, "liability_id");
  if (txn === undefined || txn === null || liability === undefined || liability === null) throw new HttpError(400, "transaction_id and liability_id are required");
  return json(await liabilitiesService.applyMatch(currentUserId(ctx), txn, liability));
}

export async function matchState(ctx: Ctx): Promise<Result> {
  return json({ can_undo: await liabilitiesService.canUndoMatch(currentUserId(ctx), parseId(ctx)) });
}

export async function undoMatch(ctx: Ctx): Promise<Result> {
  return json(await liabilitiesService.undoMatch(currentUserId(ctx), parseId(ctx)));
}
