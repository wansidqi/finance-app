import { currentUserId } from "../../shared/auth";
import { json, parseBody } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as taxReliefService from "./tax-relief.service";

function year(ctx: Ctx): number {
  return taxReliefService.parseYear(ctx.params.year);
}

export async function caps(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.getCapsForYear(currentUserId(ctx), year(ctx)));
}

export async function updateCap(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.updateCap(currentUserId(ctx), year(ctx), ctx.params.key, parseBody(ctx)));
}

export async function summary(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.getReliefSummary(currentUserId(ctx), year(ctx)));
}

export async function transactions(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.getReliefTransactions(currentUserId(ctx), year(ctx)));
}

export async function syncState(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.getSyncState(currentUserId(ctx)));
}

export async function syncCheck(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.runAndRecordSyncCheck(currentUserId(ctx), year(ctx)));
}

export async function syncPreview(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.previewSyncCheck(currentUserId(ctx), year(ctx)));
}

export async function syncApply(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.applySyncDiffs(currentUserId(ctx), year(ctx), parseBody(ctx)));
}

export async function syncDismiss(ctx: Ctx): Promise<Result> {
  return json(await taxReliefService.dismissPendingDiffs(currentUserId(ctx)));
}
