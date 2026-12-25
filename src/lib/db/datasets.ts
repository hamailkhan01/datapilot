import type { Database, SqlValue } from "sql.js";
import { parseCsv } from "../csv";
import type { DatasetInfo, Dimension, Metric, Semantic, TableInfo } from "../types";
import { insertAll, query, sqlite } from "./engine";
import { SAMPLES } from "./samples";

export interface Loaded {
  info: DatasetInfo;
  semantic: Semantic;
  /** A fresh, throwaway copy of the database for one request. */
  open: () => Database;
  tables: string[];
}

export class DatasetError extends Error {
  constructor(message: string, public details?: string[]) {
    super(message);
  }
}

const today = () => new Date().toISOString().slice(0, 10);
const cache = new Map<string, Promise<Loaded>>();

async function describe(db: Database, tables: Record<string, string>): Promise<TableInfo[]> {
  return Object.entries(tables).map(([name, description]) => {
    const cols = query(db, `PRAGMA table_info(${name})`).rows.map((r) => ({ name: String(r[1]), type: String(r[2] || "TEXT") }));
    const rows = Number(query(db, `SELECT COUNT(*) FROM ${name}`).rows[0][0]);
    const sample = query(db, `SELECT * FROM ${name} LIMIT 3`).rows;
    return { name, description, rows, columns: cols.map((c, i) => ({ ...c, sample: sample.map((r) => (r[i] === null ? "" : String(r[i]))) })) };
  });
}

/** Fills each dimension's known values (used to spot filters like "delivery" or "Line B" in a question). */
function withValues(db: Database, semantic: Semantic): Semantic {
  const dims = semantic.dimensions.map((d) => {
    const all = new Set<string>();
    for (const [baseId, on] of Object.entries(d.on)) {
      const base = semantic.bases[baseId];
      const joins = on.joins.map((j) => base.joins[j]).join(" ");
      for (const r of query(db, `SELECT DISTINCT ${on.sql} FROM ${base.from} ${joins} WHERE ${on.sql} IS NOT NULL LIMIT 61`).rows) all.add(String(r[0]));
    }
    return { ...d, values: all.size > 60 ? [] : [...all] };
  });
  return { ...semantic, dimensions: dims };
}

export function loadSample(id: string, asOf = today()): Promise<Loaded> {
  const def = SAMPLES.find((s) => s.id === id);
  if (!def) return Promise.reject(new DatasetError(`Unknown dataset "${id}".`));
  const key = `${id}:${asOf}`;
  if (!cache.has(key)) {
    if (cache.size > 12) cache.clear();
    cache.set(
      key,
      (async () => {
        const SQL = await sqlite();
        const db = new SQL.Database();
        def.build(db, asOf);
        const semantic = withValues(db, def.semantic);
        const tables = await describe(db, def.tables);
        const bytes = db.export();
        db.close();
        return {
          semantic,
          tables: Object.keys(def.tables),
          open: () => new SQL.Database(bytes),
          info: { id: def.id, name: def.name, industry: def.industry, description: def.description, asOf, tables, suggestions: def.suggestions, metrics: semantic.metrics.map((m) => ({ id: m.id, label: m.label })), dimensions: semantic.dimensions.map((d) => ({ id: d.id, label: d.label })) },
        };
      })(),
    );
  }
  return cache.get(key)!;
}

const ident = (s: string, i: number) => {
  const clean = s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || `col_${i + 1}`;
  return /^[0-9]/.test(clean) ? `c_${clean}` : clean;
};
const isNum = (v: string) => /^-?[$£€]?\d{1,3}(,\d{3})*(\.\d+)?$|^-?[$£€]?\d+(\.\d+)?%?$/.test(v.trim());
const toNum = (v: string) => Number(v.replace(/[$£€,%]/g, ""));
const DATE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$|^\d{1,2}\/\d{1,2}\/\d{4}$/;
const toIso = (v: string) => {
  const t = v.trim();
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return t.replace("T", " ").slice(0, 16);
};
const MONEY = /price|revenue|sales|amount|total|cost|spend|value|profit|income|fee|usd|eur|gbp/;

/**
 * Turns an uploaded CSV into a one-table database and builds a semantic layer for it automatically:
 * number columns become totals and averages, text columns with few distinct values become groupings,
 * and the first date column becomes the time axis.
 */
export async function loadCsv(text: string, name = "Uploaded data"): Promise<Loaded> {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new DatasetError("The CSV needs a header row and at least one data row.");
  if (rows.length > 50_001) throw new DatasetError("Up to 50,000 rows per upload.");
  const header = rows[0].map((h, i) => ident(h, i));
  const seen = new Map<string, number>();
  const cols = header.map((h) => {
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    return n > 1 ? `${h}_${n}` : h;
  });
  if (cols.length > 60) throw new DatasetError("Up to 60 columns per upload.");
  const body = rows.slice(1).map((r) => cols.map((_, i) => (r[i] ?? "").trim()));
  const kinds = cols.map((_, i) => {
    const vals = body.map((r) => r[i]).filter((v) => v !== "");
    if (!vals.length) return "text" as const;
    if (vals.every(isNum)) return "number" as const;
    if (vals.every((v) => DATE.test(v))) return "date" as const;
    return "text" as const;
  });
  const SQL = await sqlite();
  const db = new SQL.Database();
  db.run(`CREATE TABLE data (${cols.map((c, i) => `"${c}" ${kinds[i] === "number" ? "REAL" : "TEXT"}`).join(", ")})`);
  insertAll(db, "data", cols.map((c) => `"${c}"`), body.map((r) => r.map((v, i): SqlValue => (v === "" ? null : kinds[i] === "number" ? toNum(v) : kinds[i] === "date" ? toIso(v) : v))));
  const timeCol = cols.find((_, i) => kinds[i] === "date");
  const metrics: Metric[] = [{ id: "rows", label: "Rows", synonyms: ["rows", "records", "count", "how many", "number of", "entries"], base: "data", sql: "COUNT(*)", joins: [], format: "count", higherIsBetter: true, additive: true, level: "row" }];
  cols.forEach((c, i) => {
    if (kinds[i] !== "number" || /(^|_)(id|zip|year|code)$/.test(c)) return;
    const words = c.replace(/_/g, " ");
    const format = MONEY.test(c) ? "money" : "number";
    metrics.push({ id: `sum_${c}`, label: `Total ${words}`, synonyms: [`total ${words}`, `sum of ${words}`, words, ...(words.endsWith("s") ? [] : [`${words}s`])], base: "data", sql: `SUM("${c}")`, joins: [], format, higherIsBetter: true, additive: true, level: "row" });
    metrics.push({ id: `avg_${c}`, label: `Average ${words}`, synonyms: [`average ${words}`, `avg ${words}`, `mean ${words}`], base: "data", sql: `AVG("${c}")`, joins: [], format, higherIsBetter: true, additive: false, level: "row" });
  });
  const dims: Dimension[] = [];
  cols.forEach((c, i) => {
    if (kinds[i] !== "text") return;
    const distinct = Number(query(db, `SELECT COUNT(DISTINCT "${c}") FROM data`).rows[0][0]);
    if (distinct < 2 || distinct > 200) return;
    const words = c.replace(/_/g, " ");
    dims.push({ id: c, label: words.charAt(0).toUpperCase() + words.slice(1), synonyms: [words, `${words}s`, `${words}es`], on: { data: { sql: `"${c}"`, joins: [], level: "row" } }, values: [] });
  });
  const semantic = withValues(db, { bases: { data: { from: "data", time: timeCol ? `"${timeCol}"` : "", joins: {} } }, metrics, dimensions: dims });
  const tables = await describe(db, { data: `${body.length} rows uploaded from your CSV` });
  const last = timeCol ? String(query(db, `SELECT MAX("${timeCol}") FROM data`).rows[0][0] ?? "").slice(0, 10) : "";
  const asOf = last ? new Date(Date.parse(`${last}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : today();
  const bytes = db.export();
  db.close();
  const firstMetric = metrics[1] ?? metrics[0];
  const suggestions = [
    dims[0] ? `${firstMetric.label} by ${dims[0].label.toLowerCase()}` : `${firstMetric.label}`,
    timeCol ? `${firstMetric.label} per month` : `How many rows are there?`,
    dims[1] ? `Top 5 ${dims[1].label.toLowerCase().replace(/([^s])$/, "$1s")} by ${firstMetric.label.toLowerCase()}` : `Average ${firstMetric.label.replace(/^Total /, "").toLowerCase()}`,
  ];
  return { semantic, tables: ["data"], open: () => new SQL.Database(bytes), info: { id: "upload", name, industry: "Your data", description: `${body.length} rows, ${cols.length} columns`, asOf, tables, suggestions, metrics: metrics.map((m) => ({ id: m.id, label: m.label })), dimensions: dims.map((d) => ({ id: d.id, label: d.label })) } };
}
