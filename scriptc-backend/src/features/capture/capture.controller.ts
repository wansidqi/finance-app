import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as captureService from "./capture.service";

export async function ingest(ctx: Ctx): Promise<Result> {
  return json(await captureService.ingest(currentUserId(ctx), parseBody(ctx)));
}

export async function accounts(ctx: Ctx): Promise<Result> {
  return json(await captureService.linkableAccounts(currentUserId(ctx)));
}

export async function accountRules(ctx: Ctx): Promise<Result> {
  return json(await captureService.rulesForAccount(currentUserId(ctx), parseId(ctx)));
}

export async function suggest(ctx: Ctx): Promise<Result> {
  return json(await captureService.suggest(currentUserId(ctx), parseBody(ctx)));
}

export async function learn(ctx: Ctx): Promise<Result> {
  return json(await captureService.learn(currentUserId(ctx), parseBody(ctx)));
}

export async function listRules(ctx: Ctx): Promise<Result> {
  return json(await captureService.listRules(currentUserId(ctx)));
}

export async function removeRule(ctx: Ctx): Promise<Result> {
  await captureService.removeRule(currentUserId(ctx), parseId(ctx));
  return { status: 204 };
}

export async function linkWaiting(ctx: Ctx): Promise<Result> {
  return json(await captureService.linkWaiting(currentUserId(ctx)));
}

export async function lastLogId(ctx: Ctx): Promise<Result> {
  return json(await captureService.lastLogId(currentUserId(ctx)));
}

export async function logAfter(ctx: Ctx): Promise<Result> {
  return json(await captureService.logAfter(currentUserId(ctx), parseId(ctx)));
}

export async function prune(ctx: Ctx): Promise<Result> {
  return json(await captureService.prune(currentUserId(ctx)));
}
