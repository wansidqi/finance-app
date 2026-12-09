import { HttpError } from "./errors";

export type Body = Record<string, unknown>;

// Readers for request bodies. undefined = key absent, null = explicit null.

export function readString(d: Body, k: string): string | null | undefined {
  const v = d[k];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") throw new HttpError(400, k + " must be a string");
  return v;
}

export function readNumber(d: Body, k: string): number | null | undefined {
  const v = d[k];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new HttpError(400, k + " must be a number");
  return v;
}

export function readInt(d: Body, k: string): number | null | undefined {
  const v = readNumber(d, k);
  if (v !== undefined && v !== null && !Number.isInteger(v)) throw new HttpError(400, k + " must be an integer");
  return v;
}

export function readBool(d: Body, k: string): boolean | undefined {
  const v = d[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw new HttpError(400, k + " must be a boolean");
  return v;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
