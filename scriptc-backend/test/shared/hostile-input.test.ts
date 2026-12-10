import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { escapeId, escapeValue, formatSql } from "../../src/shared/mysql/format";

// Hostile input against the client-side escaping (the client has no prepared
// statements, so escaping is the only barrier). Pure tests always run; the
// database tests run when MYSQL_TEST_URL is set.

const HOSTILE: string[] = [
  "x' OR '1'='1",
  "x\" OR \"1\"=\"1",
  "'; DROP TABLE t_hostile; --",
  "\\",
  "\\'",
  "\\\\'",
  "''",
  "'\\",
  "a\\' OR 1=1 -- ",
  "\0",
  "\0'",
  "\x1a",
  "\n'\r\n",
  "\b\t",
  "/* c */ ' /* c */",
  "# '",
  "-- '",
  "`; DROP TABLE t_hostile; --",
  "%_\\%\\_",
  "?",
  "??",
  "? ?? ?",
  "ʼ OR 1=1 --", // U+02BC modifier apostrophe
  "＇ OR 1=1 --", // U+FF07 fullwidth apostrophe
  "‘ OR 1=1 --’", // curly quotes
  "＼＇", // fullwidth backslash + apostrophe
  "ü ñ 日本語 😀 \u{1F4A9}",
  "\u0000\u0001\u001f\u007f\u0080\u009f",
  "  ",
  "x".repeat(10_000) + "'",
];

describe("escaping, pure", () => {
  test("a hostile value never leaves an unescaped quote", () => {
    for (const v of HOSTILE) {
      const lit = escapeValue(v);
      expect(lit.startsWith("'") && lit.endsWith("'")).toBe(true);
      // Walk the literal the way MySQL does (backslash escapes the next char):
      // the closing quote must be the first unescaped quote after the opening one.
      let i = 1;
      let closedAt = -1;
      while (i < lit.length) {
        if (lit[i] === "\\") {
          i += 2;
          continue;
        }
        if (lit[i] === "'") {
          closedAt = i;
          break;
        }
        i++;
      }
      expect(closedAt).toBe(lit.length - 1);
      expect(lit).not.toContain("\0");
      expect(lit).not.toContain("\x1a");
    }
  });

  test("placeholders inside a value are not expanded again", () => {
    expect(formatSql("SELECT ?, ?", ["? ??", "b"])).toBe("SELECT '? ??', 'b'");
    expect(formatSql("SELECT ?, ??", ["??", "col"])).toBe("SELECT '??', `col`");
  });

  test("hostile identifiers stay one quoted identifier", () => {
    expect(escapeId("a`; DROP TABLE x; --")).toBe("`a``; DROP TABLE x; --`");
    expect(escapeId("``")).toBe("`" + "````" + "`");
    expect(formatSql("UPDATE ?? SET ?", ["t", { "a` = 1, `b": 2 }])).toBe("UPDATE `t` SET `a`` = 1, ``b` = 2");
  });

  test("non-primitive and unsafe values are refused, not stringified", () => {
    expect(() => escapeValue(NaN)).toThrow();
    expect(() => escapeValue(-Infinity)).toThrow();
    expect(() => escapeValue(() => 1)).toThrow();
    expect(() => escapeValue(Symbol("x"))).toThrow();
    expect(() => escapeValue([{ a: 1 }])).toThrow();
  });

  test("number-looking strings stay strings", () => {
    expect(escapeValue("1 OR 1=1")).toBe("'1 OR 1=1'");
    expect(escapeValue("0x41")).toBe("'0x41'");
  });

  test("an object where a scalar was expected expands to a SET list, never raw SQL", () => {
    // A JSON body can smuggle an object into a `?`: it must become `col = value` pairs only.
    const sql = formatSql("SELECT * FROM t WHERE a = ?", [{ "1 OR 1": "x" }]);
    expect(sql).toBe("SELECT * FROM t WHERE a = `1 OR 1` = 'x'");
    expect(sql).not.toMatch(/OR 1[^`]/);
  });
});

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("escaping against a real server", () => {
  let pool: import("../../src/shared/mysql/client").MysqlPool;

  beforeAll(async () => {
    const { MysqlPool, parseMysqlUrl } = await import("../../src/shared/mysql/client");
    pool = new MysqlPool(parseMysqlUrl(url ?? ""), 3);
    await pool.query("DROP TABLE IF EXISTS t_hostile");
    await pool.query(
      "CREATE TABLE t_hostile (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(12000) NULL, note TEXT NULL, n INT NOT NULL DEFAULT 0) DEFAULT CHARSET=utf8mb4",
    );
  });
  afterAll(async () => {
    await pool.query("DROP TABLE IF EXISTS t_hostile");
  });

  test("every hostile string round-trips byte for byte, as a value and in SET", async () => {
    for (const v of HOSTILE) {
      const ins = (await pool.query("INSERT INTO ?? SET ?", ["t_hostile", { name: v, note: v }])) as { insertId: number };
      const row = ((await pool.query("SELECT name, note FROM ?? WHERE id = ?", ["t_hostile", ins.insertId])) as { name: string; note: string }[])[0];
      expect(row.name).toBe(v);
      expect(row.note).toBe(v);
      // And it matches itself in a WHERE.
      const hit = (await pool.query("SELECT id FROM ?? WHERE id = ? AND name = ?", ["t_hostile", ins.insertId, v])) as unknown[];
      expect(hit).toHaveLength(1);
    }
  });

  test("injection payloads change nothing: no extra rows, table survives, nothing updated", async () => {
    await pool.query("DELETE FROM ??", ["t_hostile"]);
    await pool.query("INSERT INTO ?? SET ?", ["t_hostile", { name: "keep", n: 7 }]);
    const payloads = ["' OR '1'='1", "\\' OR 1=1 -- ", "'; UPDATE t_hostile SET n = 99; --", "1; DROP TABLE t_hostile"];
    for (const p of payloads) {
      const rows = (await pool.query("SELECT * FROM ?? WHERE name = ?", ["t_hostile", p])) as unknown[];
      expect(rows).toHaveLength(0);
      await pool.query("INSERT INTO ?? SET ?", ["t_hostile", { name: p }]);
    }
    const all = (await pool.query("SELECT n FROM ?? WHERE name = ?", ["t_hostile", "keep"])) as { n: number }[];
    expect(all).toEqual([{ n: 7 }]);
    const count = (await pool.query("SELECT COUNT(*) AS c FROM ??", ["t_hostile"])) as { c: number }[];
    expect(Number(count[0].c)).toBe(1 + payloads.length);
  });

  test("multi-statement text is rejected by the server, not run", async () => {
    // Even if escaping failed, the connection does not allow stacked queries.
    await expect(pool.query("SELECT 1; DROP TABLE t_hostile")).rejects.toThrow();
    const c = (await pool.query("SELECT COUNT(*) AS c FROM ??", ["t_hostile"])) as { c: number }[];
    expect(Number(c[0].c)).toBeGreaterThan(0);
  });

  test("hostile identifier is a column name that does not exist, never executed", async () => {
    await expect(pool.query("SELECT ?? FROM ??", ["name`, (SELECT 1) AS `x", "t_hostile"])).rejects.toThrow();
    await expect(pool.query("INSERT INTO ?? SET ?", ["t_hostile", { "n = 1, name": "x" }])).rejects.toThrow();
  });

  test("LIKE wildcards in a value are not injection (still literal data)", async () => {
    await pool.query("DELETE FROM ??", ["t_hostile"]);
    await pool.query("INSERT INTO ?? SET ?", ["t_hostile", { name: "100%" }]);
    await pool.query("INSERT INTO ?? SET ?", ["t_hostile", { name: "abc" }]);
    const rows = (await pool.query("SELECT name FROM ?? WHERE name = ?", ["t_hostile", "%"])) as unknown[];
    expect(rows).toHaveLength(0);
  });

  test("sql_mode NO_BACKSLASH_ESCAPES is off on every pooled connection", async () => {
    const modes = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(() => pool.query("SELECT @@SESSION.sql_mode AS m, @@SESSION.character_set_client AS cs")),
    );
    for (const r of modes) {
      const row = (r as { m: string; cs: string }[])[0];
      expect(row.m).not.toContain("NO_BACKSLASH_ESCAPES");
      expect(row.cs).toBe("utf8mb4");
    }
  });
});
