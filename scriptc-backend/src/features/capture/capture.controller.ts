import { currentUserId } from "../../shared/auth";
import { HttpError } from "../../shared/errors";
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
  // 0 is valid here: "from the beginning". An empty log reports last id 0 (the dev
  // capture test snapshots it, then asks for everything after it), and the device's
  // WHERE id > 0 accepts it too. Every other id route still requires a positive id.
  const raw = Number(ctx.params.id);
  if (!Number.isInteger(raw) || raw < 0) throw new HttpError(400, "Invalid id");
  return json(await captureService.logAfter(currentUserId(ctx), raw));
}

export async function prune(ctx: Ctx): Promise<Result> {
  return json(await captureService.prune(currentUserId(ctx)));
}
