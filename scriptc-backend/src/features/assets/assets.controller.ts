import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import { readInt, readNumber } from "../../shared/validate";
import * as assetsService from "./assets.service";

function required(v: number | null | undefined, name: string): number {
  if (v === undefined || v === null) throw new HttpError(400, name + " is required");
  return v;
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await assetsService.listAccounts(currentUserId(ctx)));
}

export async function getById(ctx: Ctx): Promise<Result> {
  const row = await assetsService.getAccount(currentUserId(ctx), parseId(ctx));
  if (row === null) throw new HttpError(404, "account not found");
  return json(row);
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await assetsService.createAccount(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  const row = await assetsService.updateAccount(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (row === null) throw new HttpError(404, "account not found");
  return json(row);
}

export async function remove(ctx: Ctx): Promise<Result> {
  await assetsService.deleteAccount(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function reorder(ctx: Ctx): Promise<Result> {
  await assetsService.reorderAccounts(currentUserId(ctx), parseBody(ctx).ids);
  return { status: 204 };
}

export async function history(ctx: Ctx): Promise<Result> {
  return json(await assetsService.accountHistory(currentUserId(ctx), parseId(ctx)));
}

export async function setTotal(ctx: Ctx): Promise<Result> {
  const body = parseBody(ctx);
  const total = required(readNumber(body, "total"), "total");
  const target = required(readInt(body, "allocation_id"), "allocation_id");
  const delta = await assetsService.setAccountTotal(currentUserId(ctx), parseId(ctx), total, target);
  return json({ delta });
}

export async function adjustBalance(ctx: Ctx): Promise<Result> {
  const delta = readNumber(parseBody(ctx), "delta");
  if (delta === undefined || delta === null) throw new HttpError(400, "delta is required");
  return json({ applied: await assetsService.adjustBalance(currentUserId(ctx), parseId(ctx), delta) });
}

export async function listAccountAllocations(ctx: Ctx): Promise<Result> {
  return json(await assetsService.listAccountAllocations(currentUserId(ctx), parseId(ctx)));
}

export async function listAllocations(ctx: Ctx): Promise<Result> {
  return json(await assetsService.listAllocations(currentUserId(ctx)));
}

export async function addAllocation(ctx: Ctx): Promise<Result> {
  return json(await assetsService.addAllocation(currentUserId(ctx), parseBody(ctx)), 201);
}

export async function updateAllocation(ctx: Ctx): Promise<Result> {
  const row = await assetsService.updateAllocation(currentUserId(ctx), parseId(ctx), parseBody(ctx));
  if (row === null) throw new HttpError(404, "allocation not found");
  return json(row);
}

export async function removeAllocation(ctx: Ctx): Promise<Result> {
  await assetsService.deleteAllocation(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function setDefaultAllocation(ctx: Ctx): Promise<Result> {
  const row = await assetsService.setDefaultAllocation(currentUserId(ctx), parseId(ctx));
  if (row === null) throw new HttpError(404, "allocation not found");
  return json(row);
}

export async function moveBetweenAllocations(ctx: Ctx): Promise<Result> {
  const body = parseBody(ctx);
  await assetsService.moveBetweenAllocations(
    currentUserId(ctx),
    required(readInt(body, "from_id"), "from_id"),
    required(readInt(body, "to_id"), "to_id"),
    required(readNumber(body, "amount"), "amount"),
  );
  return { status: 204 };
}
