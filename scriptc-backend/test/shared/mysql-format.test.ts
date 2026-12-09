import { describe, expect, test } from "vitest";
import { escapeId, formatSql } from "../../src/shared/mysql/format";

describe("formatSql", () => {
  test("values, identifiers and NULL", () => {
    expect(formatSql("SELECT * FROM ?? WHERE id = ? AND a = ?", ["t", 5, null])).toBe(
      "SELECT * FROM `t` WHERE id = 5 AND a = NULL",
    );
  });

  test("escapes quotes, backslashes and control characters", () => {
    expect(formatSql("SELECT ?", ["a'b\\c\n\0\"\x1a"])).toBe("SELECT 'a\\'b\\\\c\\n\\0\\\"\\Z'");
  });

  test("injection attempt stays inside the literal", () => {
    expect(formatSql("SELECT ?", ["x' OR '1'='1"])).toBe("SELECT 'x\\' OR \\'1\\'=\\'1'");
  });

  test("object expands to a SET list", () => {
    expect(formatSql("UPDATE ?? SET ? WHERE id = ?", ["t", { a: 1, b: "x", c: null }, 2])).toBe(
      "UPDATE `t` SET `a` = 1, `b` = 'x', `c` = NULL WHERE id = 2",
    );
  });

  test("arrays expand to a comma list; booleans", () => {
    expect(formatSql("WHERE id IN (?) AND ok = ?", [[1, 2, 3], true])).toBe("WHERE id IN (1, 2, 3) AND ok = true");
  });

  test("identifier escaping, including backticks and dots", () => {
    expect(escapeId("a`b")).toBe("`a``b`");
    expect(escapeId("db.t")).toBe("`db`.`t`");
  });

  test("placeholder count mismatches throw", () => {
    expect(() => formatSql("SELECT ?", [])).toThrow();
    expect(() => formatSql("SELECT 1", [1])).toThrow();
    expect(() => formatSql("SELECT ?", [Infinity])).toThrow();
  });
});
