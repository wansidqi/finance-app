import { currentUserId } from "../../shared/auth";
import { json, parseBody } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as devicesService from "./devices.service";

export async function registerDevice(ctx: Ctx): Promise<Result> {
  return json(await devicesService.registerDevice(currentUserId(ctx), parseBody(ctx)));
}

export async function listDevices(ctx: Ctx): Promise<Result> {
  return json(await devicesService.listDevices(currentUserId(ctx)));
}

export async function unregisterDevice(ctx: Ctx): Promise<Result> {
  return json(await devicesService.unregisterDevice(currentUserId(ctx), parseBody(ctx)));
}
