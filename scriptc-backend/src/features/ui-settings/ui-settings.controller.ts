import { HttpError } from "../../shared/errors";
import { currentUserId } from "../../shared/auth";
import { json, parseBody, parseId } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as uiSettingsService from "./ui-settings.service";

export async function getSettings(ctx: Ctx): Promise<Result> {
  return json(await uiSettingsService.getSettings(currentUserId(ctx)));
}

export async function putSettings(ctx: Ctx): Promise<Result> {
  return json(await uiSettingsService.putSettings(currentUserId(ctx), parseBody(ctx)));
}
