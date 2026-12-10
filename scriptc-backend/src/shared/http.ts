import { createServer } from "node:http";
import { config } from "./config";
import { HttpError } from "./errors";

// Tiny router on node:http. Replaces Hono + @hono/node-server (neither reaches
// 100% static under scriptc). Intentionally small: exact segments + ":param".

export interface Ctx {
  method: string;
  path: string;
  params: Record<string, string>;
  headers: Record<string, string>;
  /** Query-string parameters (last value wins). */
  query: Record<string, string>;
  rawBody: string;
  /** Set by requireUser (shared/auth.ts) once the session key checks out. */
  auth?: { userId: string; sessionId: number | null; method: string };
}

export interface Result {
  status: number;
  body?: unknown;
}

export type Handler = (ctx: Ctx) => Promise<Result>;

export function json(body: unknown, status = 200): Result {
  return { status, body };
}

export function parseId(ctx: Ctx): number {
  const id = Number(ctx.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid id");
  return id;
}

export function parseBody(ctx: Ctx): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(ctx.rawBody);
  } catch {
    throw new HttpError(400, "Body must be valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, "Body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

export interface Route {
  method: string;
  segments: string[];
  handler: Handler;
}

function split(path: string): string[] {
  return path.split("/").filter((s) => s.length > 0);
}

/** A malformed escape such as "%" or "%E0%A4%A" is the client's mistake: 400, not a crash. */
function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw new HttpError(400, "Malformed percent-encoding in the path");
  }
}

export class Router {
  routes: Route[] = [];

  add(method: string, path: string, handler: Handler): void {
    this.routes.push({ method, segments: split(path), handler });
  }

  /** Copy every route of `sub` under `prefix`. First registered match wins. */
  mount(prefix: string, sub: Router): void {
    const head = split(prefix);
    for (const r of sub.routes) {
      this.routes.push({ method: r.method, segments: head.concat(r.segments), handler: r.handler });
    }
  }

  async handle(method: string, path: string, headers: Record<string, string>, rawBody: string, query: Record<string, string> = {}): Promise<Result> {
    const parts = split(path);
    for (const route of this.routes) {
      if (route.method !== method || route.segments.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < parts.length; i++) {
        const seg = route.segments[i];
        if (seg.startsWith(":")) params[seg.slice(1)] = decodeSegment(parts[i]);
        else if (seg !== parts[i]) {
          ok = false;
          break;
        }
      }
      if (ok) return route.handler({ method, path, params, headers, query, rawBody });
    }
    return json({ error: "Not found" }, 404);
  }
}

/** Request body limit for a path: the file routes may carry a base64 file, everything else is small JSON. */
export function bodyLimitFor(path: string, maxBody: number, maxFileBody: number): number {
  const isFileRoute = path === "/api/receipts" || path.startsWith("/api/receipts/") || path === "/api/vault" || path.startsWith("/api/vault/");
  return isFileRoute ? maxFileBody : maxBody;
}

/** How much of a refused upload is read and discarded so the client can receive the 413. */
const DRAIN_LIMIT_BYTES = 64 * 1024 * 1024;

export function startServer(router: Router, port: number, onListening: () => void): void {
  const server = createServer((req, res) => {
    const rawPath = (req.url ?? "/").split("?")[0];
    const limit = bodyLimitFor(rawPath, config.maxBodyBytes, config.maxFileBodyBytes);
    const chunks: Buffer[] = [];
    let received = 0;
    let tooLarge = false;
    const refuse = (): void => {
      tooLarge = true;
      chunks.length = 0;
      res.writeHead(413, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Request body is too large (max " + Math.floor(limit / 1024) + " KB for this route)" }));
    };
    // Answer 413 straight away from the declared size, but keep reading (and throwing away) what
    // is still being sent: closing mid-upload makes the client see a connection reset, not the 413.
    if (Number(req.headers["content-length"] ?? 0) > limit) refuse();
    req.on("data", (c: Buffer) => {
      received += c.length;
      if (tooLarge) {
        // Not a real client: stop reading something that never ends.
        if (received > DRAIN_LIMIT_BYTES) req.destroy();
        return;
      }
      if (received > limit) {
        // No (or a false) Content-Length and the body turned out too big.
        refuse();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (tooLarge) return;
      const headers: Record<string, string> = {};
      for (const key of Object.keys(req.headers)) {
        const v = req.headers[key];
        if (typeof v === "string") headers[key] = v;
      }
      const url = new URL(req.url ?? "/", "http://localhost");
      const query: Record<string, string> = {};
      url.searchParams.forEach((value, name) => {
        query[name] = value;
      });
      router
        .handle(req.method ?? "GET", url.pathname, headers, Buffer.concat(chunks).toString("utf8"), query)
        .catch((err: unknown): Result => {
          if (err instanceof HttpError) return json({ error: err.message }, err.status);
          console.error(err);
          return json({ error: "Internal server error" }, 500);
        })
        .then((out) => {
          if (out.body === undefined) {
            res.writeHead(out.status);
            res.end();
          } else {
            res.writeHead(out.status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(out.body));
          }
        });
    });
  });
  server.listen(port, onListening);
}
