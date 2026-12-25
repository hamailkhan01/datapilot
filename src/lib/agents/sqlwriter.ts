import type { SqlValue } from "sql.js";
import type { Intent, Semantic } from "../types";
import { dimOf } from "./interpreter";

export class IntentError extends Error {}

export interface BuiltSql {
  sql: string;
  params: SqlValue[];
  /** The same query with values written in, for people to read and copy. */
  display: string;
  shape: "single" | "group" | "series";
}

const WEEKDAY_LABEL = (t: string) => `CASE CAST(strftime('%w', ${t}) AS INTEGER) WHEN 1 THEN 'Mon' WHEN 2 THEN 'Tue' WHEN 3 THEN 'Wed' WHEN 4 THEN 'Thu' WHEN 5 THEN 'Fri' WHEN 6 THEN 'Sat' ELSE 'Sun' END`;
const lit = (v: SqlValue) => (typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

/**
 * The SQL writer agent (rule-based): builds one SELECT from the interpreted question using only the
 * semantic layer's definitions. Values are bound as parameters, never pasted into the SQL.
 */
export function buildSql(intent: Intent, s: Semantic): BuiltSql {
  const metric = s.metrics.find((m) => m.id === intent.metric);
  if (!metric) throw new IntentError(`Unknown measure "${intent.metric}".`);
  const base = s.bases[metric.base];
  const joinKeys = new Set(metric.joins);
  const where: string[] = [];
  const params: SqlValue[] = [];
  let lineLevel = metric.level === "line";

  const dim = intent.dimension ? dimOf(s, intent.dimension) : null;
  const dimOn = dim ? dim.on[metric.base] : null;
  if (dim && !dimOn) throw new IntentError(`${dim.label} isn't recorded for ${metric.label.toLowerCase()}.`);
  if (dimOn) {
    dimOn.joins.forEach((j) => joinKeys.add(j));
    if (dimOn.level === "line") lineLevel = true;
  }
  for (const f of intent.filters) {
    const fd = dimOf(s, f.dimension);
    const on = fd?.on[metric.base];
    if (!on) continue;
    on.joins.forEach((j) => joinKeys.add(j));
    if (on.level === "line") lineLevel = true;
    where.push(`${on.sql} = ?`);
    params.push(f.value);
  }
  // A per-order number (like guests) would be counted once per dish if the dish table is joined in.
  if (lineLevel && metric.level === "row" && !/count\s*\(\s*distinct/i.test(metric.sql)) {
    throw new IntentError(`${metric.label} can't be split by ${dim?.label.toLowerCase() ?? "that filter"}: one order has several dishes, so it would be counted more than once. Try orders or items sold instead.`);
  }
  if (intent.range && base.time) {
    where.unshift(`${base.time} >= ? AND ${base.time} < ?`);
    params.unshift(intent.range.from, intent.range.to);
  }
  const joins = Object.keys(base.joins).filter((k) => joinKeys.has(k)).map((k) => base.joins[k]);
  const from = [base.from, ...joins].join("\n  ");
  const whereSql = where.length ? `\nWHERE ${where.join("\n  AND ")}` : "";
  let sql: string;
  let shape: BuiltSql["shape"];
  if (intent.grain && base.time) {
    const t = base.time;
    const period = { day: `date(${t})`, week: `date(${t}, '-6 days', 'weekday 1')`, month: `strftime('%Y-%m', ${t})`, weekday: WEEKDAY_LABEL(t), hour: `strftime('%H', ${t}) || ':00'` }[intent.grain];
    const sort = intent.grain === "weekday" ? `MIN((CAST(strftime('%w', ${t}) AS INTEGER) + 6) % 7)` : "period";
    sql = `SELECT ${period} AS period, ${metric.sql} AS value\nFROM ${from}${whereSql}\nGROUP BY period\nORDER BY ${sort}`;
    shape = "series";
  } else if (dimOn) {
    sql = `SELECT ${dimOn.sql} AS label, ${metric.sql} AS value\nFROM ${from}${whereSql}\nGROUP BY label\nHAVING value IS NOT NULL\nORDER BY value ${intent.order === "asc" ? "ASC" : "DESC"}\nLIMIT ${Math.min(intent.limit ?? 25, 50)}`;
    shape = "group";
  } else {
    sql = `SELECT ${metric.sql} AS value\nFROM ${from}${whereSql}`;
    shape = "single";
  }
  let i = 0;
  const display = sql.replace(/\?/g, () => lit(params[i++]));
  return { sql, params, display, shape };
}
