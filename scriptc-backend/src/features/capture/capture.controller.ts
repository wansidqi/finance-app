import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as captureService from "./capture.service";

export async function listCaptureAccountRules(ctx: Ctx): Promise<Result> {
  return json(await captureService.listCaptureAccountRules(currentUserId(ctx)));
}

export async function getByIdCaptureAccountRules(ctx: Ctx): Promise<Result> {
  const row = await captureService.getByIdCaptureAccountRules(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "capture_account_rules not found");
  return json(row);
}

export async function createCaptureAccountRules(ctx: Ctx): Promise<Result> {
  return json(await captureService.createCaptureAccountRules(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function updateCaptureAccountRules(ctx: Ctx): Promise<Result> {
  const row = await captureService.updateCaptureAccountRules(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "capture_account_rules not found");
  return json(row);
}

export async function removeCaptureAccountRules(ctx: Ctx): Promise<Result> {
  await captureService.removeCaptureAccountRules(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await captureService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await captureService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "pending_transactions not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await captureService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await captureService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "pending_transactions not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await captureService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
