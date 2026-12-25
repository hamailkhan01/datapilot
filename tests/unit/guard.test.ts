import { describe, expect, it } from "vitest";
import { guardSql, MAX_ROWS, SqlGuardError } from "@/lib/db/guard";

const T = ["orders", "order_items", "menu_items", "staff"];
const ok = (sql: string) => guardSql(sql, T);
const bad = (sql: string) => expect(() => guardSql(sql, T)).toThrow(SqlGuardError);

describe("SQL guard", () => {
  it("allows a plain SELECT and wraps it with a row cap", () => {
    const out = ok("SELECT channel, COUNT(*) FROM orders GROUP BY 1");
    expect(out).toContain(`LIMIT ${MAX_ROWS + 1}`);
    expect(out).toContain("FROM orders");
  });
  it("allows joins with ON, CTEs and trailing semicolons", () => {
    ok("SELECT m.name, SUM(oi.qty) FROM order_items oi JOIN menu_items m ON m.id = oi.item_id GROUP BY 1;");
    ok("WITH t AS (SELECT * FROM orders) SELECT COUNT(*) FROM t");
    ok("SELECT * FROM orders o LEFT JOIN staff s USING (id)");
  });
  it("blocks every kind of write or schema change", () => {
    for (const s of ["DELETE FROM orders", "DROP TABLE orders", "UPDATE orders SET total = 0", "INSERT INTO orders VALUES (1)", "ATTACH DATABASE 'x' AS y", "PRAGMA writable_schema = 1", "CREATE TABLE x (a)", "VACUUM", "REPLACE INTO orders VALUES (1)"]) bad(s);
  });
  it("blocks stacked statements and comment tricks", () => {
    bad("SELECT 1 FROM orders; DROP TABLE orders");
    bad("SELECT 1 FROM orders /* */; DELETE FROM orders");
    bad("SELECT 1 FROM orders -- \n; DELETE FROM orders");
  });
  it("blocks unknown and hidden tables", () => {
    bad("SELECT * FROM patients");
    bad("SELECT * FROM sqlite_master");
    bad("SELECT name FROM sqlite_schema");
  });
  it("blocks cartesian joins and runaway queries", () => {
    bad("SELECT * FROM orders, order_items");
    bad("SELECT * FROM orders CROSS JOIN order_items");
    bad("SELECT * FROM orders NATURAL JOIN staff");
    bad("SELECT * FROM orders JOIN order_items");
    bad("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT * FROM c");
    bad("SELECT * FROM orders a JOIN orders b ON 1=1 JOIN orders c ON 1=1 JOIN orders d ON 1=1 JOIN orders e ON 1=1 JOIN orders f ON 1=1");
  });
  it("does not trip on keywords inside strings or column names", () => {
    ok("SELECT 'drop table' AS note, created_at FROM orders WHERE channel = 'delete me'");
    ok("SELECT updated FROM (SELECT 1 AS updated FROM orders)");
  });
});
