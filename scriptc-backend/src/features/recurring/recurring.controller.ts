import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as recurringService from "./recurring.service";
import { parseOffset } from "../reports/reports.service";

function found<T>(row: T | null): T {
  if (row === null) throw new HttpError(404, "recurring_transactions not found");
  return row;
}

export async function list(ctx: Ctx): Promise<Result> {
  return json(await recurringService.list(currentUserId(ctx)));
}

export async function due(ctx: Ctx): Promise<Result> {
  return json(await recurringService.due(currentUserId(ctx), ctx.headers["x-today"]));
}

export async function getById(ctx: Ctx): Promise<Result> {
  return json(found(await recurringService.getById(currentUserId(ctx), parseId(ctx))));
}

export async function create(ctx: Ctx): Promise<Result> {
  return json(await recurringService.create(currentUserId(ctx), parseBody(ctx), parseOffset(ctx.headers["x-tz-offset"])), 201);
}

export async function record(ctx: Ctx): Promise<Result> {
  const body = ctx.rawBody.trim() === "" ? {} : parseBody(ctx);
  return json(found(await recurringService.record(currentUserId(ctx), parseId(ctx), body)), 201);
}

export async function update(ctx: Ctx): Promise<Result> {
  return json(found(await recurringService.update(currentUserId(ctx), parseId(ctx), parseBody(ctx))));
}

export async function skip(ctx: Ctx): Promise<Result> {
  const body = ctx.rawBody.trim() === "" ? {} : parseBody(ctx);
  return json(found(await recurringService.skip(currentUserId(ctx), parseId(ctx), body, ctx.headers["x-today"])));
}

export async function stop(ctx: Ctx): Promise<Result> {
  return json(found(await recurringService.stop(currentUserId(ctx), parseId(ctx))));
}
