import initSqlJs from "sql.js/dist/sql-wasm-inline.js";
import type { Database, SqlJsStatic, SqlValue } from "sql.js";

let ready: Promise<SqlJsStatic> | null = null;
/** SQLite compiled to WebAssembly (sql.js), loaded once per server instance. */
export const sqlite = () => (ready ??= initSqlJs());

export type Row = (string | number | null)[];

export function query(db: Database, sql: string, params: SqlValue[] = []): { columns: string[]; rows: Row[] } {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const columns = stmt.getColumnNames();
    const rows: Row[] = [];
    while (stmt.step()) rows.push(stmt.get().map((v) => (v instanceof Uint8Array ? "[binary]" : (v as string | number | null))));
    return { columns, rows };
  } finally {
    stmt.free();
  }
}

/** Inserts rows in one transaction with a prepared statement (fast even for tens of thousands of rows). */
export function insertAll(db: Database, table: string, columns: string[], rows: SqlValue[][]) {
  if (!rows.length) return;
  const stmt = db.prepare(`INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`);
  db.run("BEGIN");
  try {
    for (const r of rows) stmt.run(r);
    db.run("COMMIT");
  } finally {
    stmt.free();
  }
}
