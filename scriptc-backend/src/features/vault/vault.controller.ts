import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { bytes, json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as vaultService from "./vault.service";

function found<T>(row: T | null): T {
  if (row === null) throw new HttpError(404, "document not found");
  return row;
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await vaultService.list(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  return json(found(await vaultService.getById(currentUserId(ctx), parseId(ctx))));
}

/** Raw file bytes (no base64/JSON wrapper) for the app's cache download. */
export async function getFile(ctx: Ctx): Promise<Result> {
  const file = found(await vaultService.getFile(currentUserId(ctx), parseId(ctx)));
  return bytes(file.bytes, file.mime_type);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await vaultService.create(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  return json(found(await vaultService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx))));
}

export async function remove(ctx: Ctx): Promise<Result> {
  await vaultService.remove(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}
