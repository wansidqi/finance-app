import { currentUserId } from "../../shared/auth";
import { json } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as reportsService from "./reports.service";

export async function period(ctx: Ctx): Promise<Result> {
  const offset = reportsService.parseOffset(ctx.headers["x-tz-offset"]);
  return json(await reportsService.periodReport(currentUserId(ctx), ctx.params.kind, ctx.params.date, offset));
}

export async function history(ctx: Ctx): Promise<Result> {
  const offset = reportsService.parseOffset(ctx.headers["x-tz-offset"]);
  return json(await reportsService.history(currentUserId(ctx), ctx.params.kind, ctx.params.date, Number(ctx.params.count), offset));
}

export async function zakatPaid(ctx: Ctx): Promise<Result> {
  const offset = reportsService.parseOffset(ctx.headers["x-tz-offset"]);
  return json(await reportsService.zakatPaid(currentUserId(ctx), Number(ctx.params.year), offset));
}
