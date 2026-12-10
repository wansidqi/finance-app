// Minimal MySQL/MariaDB client on node:net + node:crypto, written because the
// `mysql`/`mysql2` packages cannot be linked/compiled by scriptc.
//
// Supported: text protocol (COM_QUERY), result sets, OK/ERR packets, a small
// connection pool, auth via mysql_native_password and the *fast* path of
// caching_sha2_password. NOT supported: TLS, prepared statements, multi
// statements, packets >= 16 MB, caching_sha2_password full authentication
// (needs RSA/TLS: use a mysql_native_password user, or MariaDB).
import { createConnection } from "node:net";
import type { Socket } from "node:net";
import { createHash } from "node:crypto";
import { formatSql } from "./format";

export type Row = Record<string, unknown>;
export interface OkResult {
  affectedRows: number;
  insertId: number;
}
export type QueryResult = Row[] | OkResult;

export interface MysqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export function parseMysqlUrl(url: string): MysqlConfig {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port === "" ? 3306 : Number(u.port),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
  };
}

const CLIENT_LONG_PASSWORD = 0x1;
const CLIENT_LONG_FLAG = 0x4;
const CLIENT_CONNECT_WITH_DB = 0x8;
const CLIENT_PROTOCOL_41 = 0x200;
const CLIENT_TRANSACTIONS = 0x2000;
const CLIENT_SECURE_CONNECTION = 0x8000;
const CLIENT_PLUGIN_AUTH = 0x80000;
const CHARSET_UTF8MB4_GENERAL_CI = 45;

function sha1(...parts: Buffer[]): Buffer {
  return createHash("sha1").update(Buffer.concat(parts)).digest();
}

function sha256(...parts: Buffer[]): Buffer {
  return createHash("sha256").update(Buffer.concat(parts)).digest();
}

function xor(a: Buffer, b: Buffer): Buffer {
  const out = Buffer.alloc(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i % b.length];
  return out;
}

function authResponse(plugin: string, password: string, scramble: Buffer): Buffer {
  if (password === "") return Buffer.alloc(0);
  const pw = Buffer.from(password, "utf8");
  if (plugin === "mysql_native_password") {
    return xor(sha1(pw), sha1(scramble, sha1(sha1(pw))));
  }
  if (plugin === "caching_sha2_password") {
    const d1 = sha256(pw);
    const d2 = sha256(d1);
    return xor(d1, sha256(d2, scramble));
  }
  throw new Error("Unsupported MySQL auth plugin: " + plugin + " (use mysql_native_password)");
}

// Reads the MySQL wire encodings out of one packet payload.
class Cursor {
  buf: Buffer;
  pos: number;

  constructor(buf: Buffer) {
    this.buf = buf;
    this.pos = 0;
  }

  eof(): boolean {
    return this.pos >= this.buf.length;
  }

  u8(): number {
    const v = this.buf[this.pos];
    this.pos += 1;
    return v;
  }

  u16(): number {
    const v = this.buf.readUInt16LE(this.pos);
    this.pos += 2;
    return v;
  }

  u32(): number {
    const v = this.buf.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }

  skip(n: number): void {
    this.pos += n;
  }

  bytes(n: number): Buffer {
    const b = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }

  rest(): Buffer {
    return this.bytes(this.buf.length - this.pos);
  }

  lenInt(): number {
    const first = this.u8();
    if (first < 0xfb) return first;
    if (first === 0xfc) return this.u16();
    if (first === 0xfd) {
      const v = this.buf[this.pos] | (this.buf[this.pos + 1] << 8) | (this.buf[this.pos + 2] << 16);
      this.pos += 3;
      return v;
    }
    const lo = this.u32();
    const hi = this.u32();
    return hi * 4294967296 + lo;
  }

  lenString(): string {
    return this.bytes(this.lenInt()).toString("utf8");
  }

  nulString(): string {
    let end = this.pos;
    while (end < this.buf.length && this.buf[end] !== 0) end++;
    const s = this.buf.toString("utf8", this.pos, end);
    this.pos = end + 1;
    return s;
  }
}

export class MysqlError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

function serverError(p: Buffer): Error {
  const c = new Cursor(p);
  c.skip(1);
  const code = c.u16();
  if (p[3] === 0x23) c.skip(6); // '#' + 5-char SQLSTATE
  return new MysqlError(code, "MySQL error " + code + ": " + c.rest().toString("utf8"));
}

interface Column {
  name: string;
  type: number;
}

function parseColumn(p: Buffer): Column {
  const c = new Cursor(p);
  c.lenString(); // catalog
  c.lenString(); // schema
  c.lenString(); // table
  c.lenString(); // org table
  const name = c.lenString();
  c.lenString(); // org name
  c.lenInt(); // length of fixed fields (0x0c)
  c.skip(2); // charset
  c.skip(4); // column length
  const type = c.u8();
  return { name, type };
}

// Column types decoded to numbers; DECIMAL/NEWDECIMAL and temporal types stay strings.
const NUMERIC_TYPES: Record<number, boolean> = { 1: true, 2: true, 3: true, 4: true, 5: true, 8: true, 9: true, 13: true };

function parseRow(p: Buffer, cols: Column[]): Row {
  const c = new Cursor(p);
  const row: Row = {};
  for (const col of cols) {
    if (p[c.pos] === 0xfb) {
      c.pos += 1;
      row[col.name] = null;
      continue;
    }
    const text = c.lenString();
    if (NUMERIC_TYPES[col.type] === true) {
      const n = Number(text);
      row[col.name] = col.type === 8 && !Number.isSafeInteger(n) ? text : n;
    } else {
      row[col.name] = text;
    }
  }
  return row;
}

class Connection {
  socket: Socket;
  closed = false;
  closeError: Error | null = null;
  lastSeq = 0;
  inbuf: Buffer = Buffer.alloc(0);
  parts: Buffer[] = [];
  queue: Buffer[] = [];
  waitResolve: ((p: Buffer) => void) | null = null;
  waitReject: ((e: Error) => void) | null = null;

  constructor(socket: Socket) {
    this.socket = socket;
    socket.on("data", (chunk: Buffer) => this.onData(chunk));
    socket.on("error", (e: Error) => this.fail(e));
    socket.on("close", () => this.fail(new Error("MySQL connection closed")));
  }

  static open(cfg: MysqlConfig): Promise<Connection> {
    return new Promise<Connection>((resolve, reject) => {
      const socket = createConnection({ host: cfg.host, port: cfg.port });
      const conn = new Connection(socket);
      socket.once("connect", () => {
        conn
          .handshake(cfg)
          .then(() => resolve(conn))
          .catch((e: unknown) => {
            conn.destroy();
            reject(e);
          });
      });
      socket.once("error", (e: Error) => reject(e));
    });
  }

  destroy(): void {
    this.closed = true;
    this.socket.destroy();
  }

  fail(e: Error): void {
    if (this.closed && this.closeError !== null) return;
    this.closed = true;
    this.closeError = e;
    const reject = this.waitReject;
    this.waitResolve = null;
    this.waitReject = null;
    if (reject !== null) reject(e);
  }

  onData(chunk: Buffer): void {
    this.inbuf = Buffer.concat([this.inbuf, chunk]);
    for (;;) {
      if (this.inbuf.length < 4) return;
      const len = this.inbuf[0] | (this.inbuf[1] << 8) | (this.inbuf[2] << 16);
      if (this.inbuf.length < 4 + len) return;
      this.lastSeq = this.inbuf[3];
      this.parts.push(this.inbuf.subarray(4, 4 + len));
      this.inbuf = this.inbuf.subarray(4 + len);
      if (len < 0xffffff) {
        const full = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
        this.parts = [];
        const resolve = this.waitResolve;
        if (resolve !== null) {
          this.waitResolve = null;
          this.waitReject = null;
          resolve(full);
        } else {
          this.queue.push(full);
        }
      }
    }
  }

  nextPacket(): Promise<Buffer> {
    const queued = this.queue.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    if (this.closed) return Promise.reject(this.closeError ?? new Error("MySQL connection closed"));
    return new Promise<Buffer>((resolve, reject) => {
      this.waitResolve = resolve;
      this.waitReject = reject;
    });
  }

  send(payload: Buffer, seq: number): void {
    if (payload.length >= 0xffffff) throw new Error("MySQL packet too large (>= 16 MB not supported)");
    const header = Buffer.alloc(4);
    header[0] = payload.length & 0xff;
    header[1] = (payload.length >> 8) & 0xff;
    header[2] = (payload.length >> 16) & 0xff;
    header[3] = seq & 0xff;
    this.socket.write(Buffer.concat([header, payload]));
  }

  async handshake(cfg: MysqlConfig): Promise<void> {
    const greet = await this.nextPacket();
    if (greet[0] === 0xff) throw serverError(greet);
    const c = new Cursor(greet);
    if (c.u8() !== 10) throw new Error("Unsupported MySQL protocol version");
    c.nulString(); // server version
    c.skip(4); // connection id
    const part1 = c.bytes(8);
    c.skip(1);
    const capLow = c.u16();
    c.skip(3); // charset + status flags
    c.skip(2); // capability flags (upper)
    const authDataLen = c.u8();
    c.skip(10);
    const part2 = c.bytes(Math.max(13, authDataLen - 8));
    let scramble: Buffer = Buffer.concat([part1, part2]).subarray(0, 20);
    let plugin = c.eof() ? "mysql_native_password" : c.nulString();
    if ((capLow & CLIENT_PROTOCOL_41) === 0) throw new Error("MySQL server too old (needs protocol 4.1)");

    let flags =
      CLIENT_LONG_PASSWORD | CLIENT_LONG_FLAG | CLIENT_PROTOCOL_41 | CLIENT_TRANSACTIONS | CLIENT_SECURE_CONNECTION | CLIENT_PLUGIN_AUTH;
    if (cfg.database !== "") flags |= CLIENT_CONNECT_WITH_DB;

    const fixed = Buffer.alloc(32);
    fixed.writeUInt32LE(flags >>> 0, 0);
    fixed.writeUInt32LE(0x01000000, 4);
    fixed[8] = CHARSET_UTF8MB4_GENERAL_CI;
    const auth = authResponse(plugin, cfg.password, scramble);
    const pieces: Buffer[] = [
      fixed,
      Buffer.from(cfg.user + "\0", "utf8"),
      Buffer.from([auth.length]),
      auth,
    ];
    if (cfg.database !== "") pieces.push(Buffer.from(cfg.database + "\0", "utf8"));
    pieces.push(Buffer.from(plugin + "\0", "utf8"));
    this.send(Buffer.concat(pieces), this.lastSeq + 1);

    for (;;) {
      const p = await this.nextPacket();
      const first = p[0];
      if (first === 0x00) break; // OK
      if (first === 0xff) throw serverError(p);
      if (first === 0xfe) {
        // Auth switch request: new plugin + new scramble.
        const sw = new Cursor(p);
        sw.skip(1);
        plugin = sw.nulString();
        scramble = sw.rest().subarray(0, 20);
        this.send(authResponse(plugin, cfg.password, scramble), this.lastSeq + 1);
        continue;
      }
      if (first === 0x01) {
        if (p[1] === 0x03) continue; // caching_sha2 fast auth success; OK follows
        throw new Error(
          "MySQL caching_sha2_password full authentication needs TLS/RSA, which this client lacks. " +
            "Use a mysql_native_password user (or MariaDB).",
        );
      }
      throw new Error("Unexpected packet during MySQL authentication");
    }
    // Backslash escaping in format.ts assumes this mode is off.
    await this.run("SET SESSION sql_mode = REPLACE(@@sql_mode, 'NO_BACKSLASH_ESCAPES', '')");
  }

  async run(sql: string): Promise<QueryResult> {
    if (this.closed) throw this.closeError ?? new Error("MySQL connection closed");
    this.send(Buffer.concat([Buffer.from([0x03]), Buffer.from(sql, "utf8")]), 0);
    const first = await this.nextPacket();
    if (first[0] === 0xff) throw serverError(first);
    if (first[0] === 0x00) {
      const ok = new Cursor(first);
      ok.skip(1);
      const affectedRows = ok.lenInt();
      const insertId = ok.lenInt();
      return { affectedRows, insertId };
    }
    const colCount = new Cursor(first).lenInt();
    const cols: Column[] = [];
    for (let i = 0; i < colCount; i++) cols.push(parseColumn(await this.nextPacket()));
    await this.nextPacket(); // EOF after column definitions
    const rows: Row[] = [];
    for (;;) {
      const p = await this.nextPacket();
      if (p[0] === 0xfe && p.length < 9) break; // EOF
      if (p[0] === 0xff) throw serverError(p);
      rows.push(parseRow(p, cols));
    }
    return rows;
  }
}

export class MysqlPool {
  cfg: MysqlConfig;
  max: number;
  idle: Connection[] = [];
  total = 0;
  waiters: (() => void)[] = [];

  constructor(cfg: MysqlConfig, max: number) {
    this.cfg = cfg;
    this.max = max;
  }

  async acquire(): Promise<Connection> {
    for (;;) {
      const c = this.idle.pop();
      if (c !== undefined) {
        if (!c.closed) return c;
        this.total--;
        continue;
      }
      if (this.total < this.max) {
        this.total++;
        try {
          return await Connection.open(this.cfg);
        } catch (e) {
          this.total--;
          throw e;
        }
      }
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
  }

  release(c: Connection): void {
    if (c.closed) this.total--;
    else this.idle.push(c);
    const next = this.waiters.shift();
    if (next !== undefined) next();
  }

  async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
    const text = params.length === 0 ? sql : formatSql(sql, params);
    const conn = await this.acquire();
    try {
      return await conn.run(text);
    } finally {
      this.release(conn);
    }
  }

  /**
   * Runs fn on one connection inside START TRANSACTION ... COMMIT; any throw rolls back.
   * A transaction the server aborts because of a concurrent write (1213 deadlock, or 1020 "record has changed since
   * last read", which MariaDB 11.8 raises under snapshot isolation) is run again from the start, so fn must be safe
   * to repeat (it is: nothing is committed when it throws).
   */
  async transaction(fn: (q: (sql: string, params?: unknown[]) => Promise<QueryResult>) => Promise<unknown>): Promise<unknown> {
    let attempt = 1;
    while (true) {
      const conn = await this.acquire();
      let retry = false;
      try {
        await conn.run("START TRANSACTION");
        try {
          const out = await fn((sql: string, params: unknown[] = []) =>
            conn.run(params.length === 0 ? sql : formatSql(sql, params)),
          );
          await conn.run("COMMIT");
          return out;
        } catch (e: unknown) {
          try {
            await conn.run("ROLLBACK");
          } catch (_rollbackFailed: unknown) {
            conn.destroy();
          }
          if (e instanceof MysqlError && (e.code === 1020 || e.code === 1213) && attempt < 8) retry = true;
          else throw e;
        }
      } finally {
        this.release(conn);
      }
      if (retry) {
        attempt++;
        await new Promise<void>((resolve) => setTimeout(resolve, attempt * 5));
      }
    }
  }
}
