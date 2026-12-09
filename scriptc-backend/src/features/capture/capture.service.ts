import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { HttpError } from "../../shared/errors";
import { readInt, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { getCaptureRulesForAccount, getLinkableAccounts, learnAccountRule, suggestAccount } from "./capture.accounts";
import { getCapturesAfter, getLastCaptureId, pruneCaptureLog } from "./capture.log";
import { captureAccountRulesTable } from "./capture.model";
import { parseCapturedEvent } from "./capture.parser";
import type { CapturedEvent } from "./capture.parser";
import { linkWaitingCaptures, recordCapture } from "./capture.recorder";

// Ported from mobile/local/capture-*.ts and pending-transaction-service.ts. The phone reads a
// payment alert and sends it here; the server parses, classifies and records it. All queries are
// scoped by userId.

function textOrNull(d: Body, k: string): string | null {
  const v = readString(d, k);
  return v === undefined ? null : v;
}

function readEvent(d: Body): CapturedEvent {
  const source = readString(d, "source");
  if (source !== "android_notification" && source !== "ios_shortcut") throw new HttpError(400, "source must be android_notification or ios_shortcut");
  const posted = d.postedAt;
  if (posted !== undefined && typeof posted !== "number") throw new HttpError(400, "postedAt must be epoch milliseconds");
  const title = textOrNull(d, "title");
  const text = textOrNull(d, "text");
  return {
    source,
    app: textOrNull(d, "app"),
    appLabel: textOrNull(d, "appLabel"),
    title: title === null ? "" : title,
    text: text === null ? "" : text,
    amount: textOrNull(d, "amount"),
    merchant: textOrNull(d, "merchant"),
    postedAt: posted === undefined ? 0 : posted,
  };
}

/**
 * Reads one alert and records it. `status` says what happened: "unreadable" (not a completed
 * payment), "recorded" (a new transaction, in `transaction`), or "skipped" (already captured, a
 * second app's alert for the same payment, confirmed a hand-recorded one, or not the user's).
 */
export async function ingest(userId: string, data: Body): Promise<Row> {
  const event = readEvent(data);
  const parsed = parseCapturedEvent(event, Date.now());
  if (parsed === null) return { status: "unreadable", transaction: null };
  const txn = await recordCapture(userId, event.source, parsed);
  return { status: txn === null ? "skipped" : "recorded", transaction: txn };
}

export function linkableAccounts(userId: string): Promise<Row[]> {
  return getLinkableAccounts(userId).then((l) => l.map((a) => ({ ...a })));
}

export function rulesForAccount(userId: string, assetId: number): Promise<Row[]> {
  return getCaptureRulesForAccount(userId, assetId);
}

export async function suggest(userId: string, data: Body): Promise<Row | null> {
  const match = await suggestAccount(userId, textOrNull(data, "source_app"), textOrNull(data, "account_hint"), textOrNull(data, "source_label"));
  return match === null ? null : { ...match };
}

export async function learn(userId: string, data: Body): Promise<Row[]> {
  const app = readString(data, "source_app");
  const line = readInt(data, "allocation_id");
  if (app === undefined || app === null || app === "") throw new HttpError(400, "source_app is required");
  if (line === undefined || line === null) throw new HttpError(400, "allocation_id is required");
  await learnAccountRule(userId, app, textOrNull(data, "account_hint"), line);
  return listRules(userId);
}

export function listRules(userId: string): Promise<Row[]> {
  return crud.list(captureAccountRulesTable, userId, "source_app, account_hint");
}

export function removeRule(userId: string, id: number): Promise<void> {
  return crud.remove(captureAccountRulesTable, userId, id);
}

export async function linkWaiting(userId: string): Promise<Row> {
  return { linked: await linkWaitingCaptures(userId) };
}

export async function lastLogId(userId: string): Promise<Row> {
  return { id: await getLastCaptureId(userId) };
}

export function logAfter(userId: string, id: number): Promise<Row[]> {
  return getCapturesAfter(userId, id);
}

export async function prune(userId: string): Promise<Row> {
  return { removed: await pruneCaptureLog(userId) };
}
