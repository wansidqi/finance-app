import { HttpError } from "../../shared/errors";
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

export async function createLiabilityPayments(ctx: Ctx): Promise<Result> {
  return json(await liabilitiesService.createLiabilityPayments(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function updateLiabilityPayments(ctx: Ctx): Promise<Result> {
  const row = await liabilitiesService.updateLiabilityPayments(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "liability_payments not found");
  return json(row);
}

export async function removeLiabilityPayments(ctx: Ctx): Promise<Result> {
  await liabilitiesService.removeLiabilityPayments(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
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
