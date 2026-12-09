// Client-side SQL parameter formatting (this client does not use prepared
// statements). `??` = identifier, `?` = value, and an object value expands to
// `a = 1, b = 2` for `SET ?` / `ON DUPLICATE KEY UPDATE ?`.
// The connection forces utf8mb4 and strips NO_BACKSLASH_ESCAPES at connect time,
// so backslash escaping below is always correct.

const ESCAPES: Record<string, string> = {
  "\0": "\\0",
  "\b": "\\b",
  "\t": "\\t",
  "\n": "\\n",
  "\r": "\\r",
  "\x1a": "\\Z",
  '"': '\\"',
  "'": "\\'",
  "\\": "\\\\",
};

function quote(s: string): string {
  let out = "'";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const esc = ESCAPES[ch];
    out += esc !== undefined ? esc : ch;
  }
  return out + "'";
}

export function escapeId(name: string): string {
  const parts = name.split(".");
  const quoted: string[] = [];
  for (const p of parts) quoted.push("`" + p.split("`").join("``") + "`");
  return quoted.join(".");
}

export function escapeValue(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("Cannot escape a non-finite number");
    return String(v);
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return quote(v);
  if (Array.isArray(v)) {
    const items: string[] = [];
    for (const item of v) items.push(escapeValue(item));
    return items.join(", ");
  }
  throw new Error("Unsupported SQL parameter type: " + typeof v);
}

function escapeSet(obj: Record<string, unknown>): string {
  const pairs: string[] = [];
  for (const key of Object.keys(obj)) pairs.push(escapeId(key) + " = " + escapeValue(obj[key]));
  return pairs.join(", ");
}

function escapeParam(v: unknown): string {
  if (typeof v === "object" && v !== null && !Array.isArray(v)) return escapeSet(v as Record<string, unknown>);
  return escapeValue(v);
}

export function formatSql(sql: string, params: unknown[]): string {
  let out = "";
  let idx = 0;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch !== "?") {
      out += ch;
      continue;
    }
    if (idx >= params.length) throw new Error("Not enough parameters for SQL placeholders");
    if (sql[i + 1] === "?") {
      out += escapeId(String(params[idx]));
      idx++;
      i++;
    } else {
      out += escapeParam(params[idx]);
      idx++;
    }
  }
  if (idx !== params.length) throw new Error("Too many parameters for SQL placeholders");
  return out;
}
