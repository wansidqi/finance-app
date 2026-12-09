import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as assetsService from "./assets.service";

export async function listAssetAllocations(ctx: Ctx): Promise<Result> {
  return json(await assetsService.listAssetAllocations(currentUserId(ctx)));
}

export async function getByIdAssetAllocations(ctx: Ctx): Promise<Result> {
  const row = await assetsService.getByIdAssetAllocations(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "asset_allocations not found");
  return json(row);
}

export async function createAssetAllocations(ctx: Ctx): Promise<Result> {
  return json(await assetsService.createAssetAllocations(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function updateAssetAllocations(ctx: Ctx): Promise<Result> {
  const row = await assetsService.updateAssetAllocations(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "asset_allocations not found");
  return json(row);
}

export async function removeAssetAllocations(ctx: Ctx): Promise<Result> {
  await assetsService.removeAssetAllocations(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function listAssetItems(ctx: Ctx): Promise<Result> {
  return json(await assetsService.listAssetItems(currentUserId(ctx)));
}

export async function getByIdAssetItems(ctx: Ctx): Promise<Result> {
  const row = await assetsService.getByIdAssetItems(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "asset_items not found");
  return json(row);
}

export async function createAssetItems(ctx: Ctx): Promise<Result> {
  return json(await assetsService.createAssetItems(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function updateAssetItems(ctx: Ctx): Promise<Result> {
  const row = await assetsService.updateAssetItems(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "asset_items not found");
  return json(row);
}

export async function removeAssetItems(ctx: Ctx): Promise<Result> {
  await assetsService.removeAssetItems(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function listAssetValueHistory(ctx: Ctx): Promise<Result> {
  return json(await assetsService.listAssetValueHistory(currentUserId(ctx)));
}

export async function getByIdAssetValueHistory(ctx: Ctx): Promise<Result> {
  const row = await assetsService.getByIdAssetValueHistory(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "asset_value_history not found");
  return json(row);
}

export async function createAssetValueHistory(ctx: Ctx): Promise<Result> {
  return json(await assetsService.createAssetValueHistory(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function updateAssetValueHistory(ctx: Ctx): Promise<Result> {
  const row = await assetsService.updateAssetValueHistory(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "asset_value_history not found");
  return json(row);
}

export async function removeAssetValueHistory(ctx: Ctx): Promise<Result> {
  await assetsService.removeAssetValueHistory(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await assetsService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await assetsService.getById(currentUserId(ctx), parseId(ctx));
  if (!row) throw new HttpError(404, "assets not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await assetsService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await assetsService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (!row) throw new HttpError(404, "assets not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await assetsService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
