import { afterAll, describe, expect, test } from "vitest";
import { MysqlPool, parseMysqlUrl } from "../../src/shared/mysql/client";

// Integration test: runs only when MYSQL_TEST_URL is set, e.g.
//   MYSQL_TEST_URL=mysql://root:testpw@127.0.0.1:3307/finance npm test
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("MysqlPool against a real server", () => {
  const pool = new MysqlPool(parseMysqlUrl(url ?? "mysql://x@localhost/x"), 3);
  afterAll(async () => {
    await pool.query("DROP TABLE IF EXISTS t_client_test");
  });

  test("DDL, insert, select, update, delete round trip with types", async () => {
    await pool.query("DROP TABLE IF EXISTS t_client_test");
    await pool.query(
      "CREATE TABLE t_client_test (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL, amt DECIMAL(10,2) NULL, n BIGINT NULL, at DATETIME NULL, note TEXT NULL)",
    );
    const ins = (await pool.query("INSERT INTO ?? SET ?", ["t_client_test", { name: "a'b\c \"q\" ünï 😀", amt: "12.50", n: 42, at: "2026-12-09 10:11:12", note: null }])) as {
      insertId: number;
      affectedRows: number;
    };
    expect(ins.insertId).toBe(1);
    expect(ins.affectedRows).toBe(1);

    const rows = (await pool.query("SELECT * FROM ?? WHERE id = ?", ["t_client_test", 1])) as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ id: 1, name: "a'b\c \"q\" ünï 😀", amt: "12.50", n: 42, at: "2026-12-09 10:11:12", note: null });

    const upd = (await pool.query("UPDATE ?? SET ? WHERE id = ?", ["t_client_test", { n: 43 }, 1])) as { affectedRows: number };
    expect(upd.affectedRows).toBe(1);
    const del = (await pool.query("DELETE FROM ?? WHERE id = ?", ["t_client_test", 1])) as { affectedRows: number };
    expect(del.affectedRows).toBe(1);
    expect(await pool.query("SELECT * FROM ??", ["t_client_test"])).toEqual([]);
  });

  test("injection attempt is stored as data", async () => {
    await pool.query("INSERT INTO ?? SET ?", ["t_client_test", { name: "x'); DROP TABLE t_client_test; --" }]);
    const rows = (await pool.query("SELECT name FROM ?? ORDER BY id DESC LIMIT 1", ["t_client_test"])) as { name: string }[];
    expect(rows[0].name).toBe("x'); DROP TABLE t_client_test; --");
  });

  test("server errors surface as Error with code", async () => {
    await expect(pool.query("SELECT * FROM does_not_exist")).rejects.toThrow(/MySQL error 1146/);
    await expect(pool.query("INSERT INTO ?? SET ?", ["t_client_test", { id: 2, name: null }])).rejects.toThrow(/MySQL error/);
  });

  test("large result and concurrent queries share the pool", async () => {
    const big = (await pool.query("SELECT seq FROM seq_1_to_5000")) as { seq: number }[];
    expect(big).toHaveLength(5000);
    expect(big[4999].seq).toBe(5000);
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => pool.query("SELECT ? AS v, SLEEP(0.05) AS s", [i])));
    expect(results.map((r) => (r as { v: number }[])[0].v)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test("bad password is rejected", async () => {
    const bad = new MysqlPool({ ...parseMysqlUrl(url ?? "mysql://x@localhost/x"), password: "wrong" }, 1);
    await expect(bad.query("SELECT 1")).rejects.toThrow(/MySQL error 1045/);
  });
});
