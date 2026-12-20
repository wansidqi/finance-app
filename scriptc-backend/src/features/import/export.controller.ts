import { currentUserId } from "../../shared/auth";
import { json } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as exportService from "./export.service";

export async function run(ctx: Ctx): Promise<Result> {
  const includeBlobs = ctx.query.blobs !== "0";
  return json(await exportService.exportData(currentUserId(ctx), ctx.query.tables, includeBlobs));
}
