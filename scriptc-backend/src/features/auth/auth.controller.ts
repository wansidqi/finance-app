import { HttpError } from "../../shared/errors";
import { json, parseBody } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import * as auth from "./auth.service";
import type { SessionInfo } from "./auth.service";

function session(ctx: Ctx): SessionInfo {
  const a = ctx.auth;
  if (a === undefined || a.sessionId === null) throw new HttpError(401, "Sign in with a session key to do this");
  return { userId: a.userId, sessionId: a.sessionId, method: a.method === "otp" ? "otp" : "password" };
}

export async function options(): Promise<Result> {
  return json(auth.options());
}

export async function register(ctx: Ctx): Promise<Result> {
  return json(await auth.register(parseBody(ctx)), 201);
}

export async function login(ctx: Ctx): Promise<Result> {
  return json(await auth.login(parseBody(ctx)));
}

export async function requestCode(ctx: Ctx): Promise<Result> {
  await auth.requestCode(parseBody(ctx));
  return json({ sent: true });
}

export async function verifyCode(ctx: Ctx): Promise<Result> {
  return json(await auth.verifyCode(parseBody(ctx)));
}

export async function me(ctx: Ctx): Promise<Result> {
  const a = ctx.auth;
  if (a === undefined) throw new HttpError(401, "Sign in required");
  return json(await auth.me(a.userId));
}

export async function logout(ctx: Ctx): Promise<Result> {
  await auth.signOut(session(ctx).sessionId);
  return { status: 204 };
}

export async function logoutOthers(ctx: Ctx): Promise<Result> {
  const s = session(ctx);
  return json({ signed_out: await auth.signOutAll(s.userId, s.sessionId) });
}

export async function changePassword(ctx: Ctx): Promise<Result> {
  return json(await auth.changePassword(session(ctx), parseBody(ctx)));
}

export async function deleteAccount(ctx: Ctx): Promise<Result> {
  return json(await auth.deleteAccount(session(ctx), parseBody(ctx)));
}
