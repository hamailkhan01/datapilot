import type { Row } from "../db/engine";
import type { Chart, Format, Intent, Semantic } from "../types";
import { dimOf } from "./interpreter";

export function fmt(v: number | string | null, f: Format = "number"): string {
  if (v === null || v === undefined || v === "") return "–";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  switch (f) {
    case "money":
      return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 }).format(n);
    case "percent":
      return `${(n * 100).toFixed(Math.abs(n * 100) < 1 ? 2 : 1)}%`;
    case "minutes":
      return `${n.toFixed(1).replace(/\.0$/, "")} min`;
    case "hours":
      return `${n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(1).replace(/\.0$/, "")} h`;
    case "days":
      return `${n.toFixed(1).replace(/\.0$/, "")} days`;
    case "count":
      return Math.round(n).toLocaleString("en-US");
    default:
      return Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n * 100) / 100);
  }
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-10-05 -> "Oct 5", 2026-10 -> "Oct 2026", anything else unchanged. */
export const when = (v: unknown) => {
  const t = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return `${MON[Number(t.slice(5, 7)) - 1]} ${Number(t.slice(8))}`;
  if (/^\d{4}-\d{2}$/.test(t)) return `${MON[Number(t.slice(5)) - 1]} ${t.slice(0, 4)}`;
  return t;
};

const pctChange = (a: number, b: number) => (a === 0 ? null : ((b - a) / Math.abs(a)) * 100);

/**
 * The Analyst agent (rule-based): writes the answer from the result rows only, picks the chart, and
 * points out what matters (the leader and its share, the trend and the peak, an unfinished last period).
 */
export function analyze(intent: Intent, s: Semantic, shape: "single" | "group" | "series", rows: Row[], asOf: string): { text: string; chart: Chart } {
  const metric = s.metrics.find((m) => m.id === intent.metric)!;
  const f = metric.format;
  const filters = intent.filters.length ? ` for ${intent.filters.map((x) => x.value).join(", ")}` : "";
  const rangeLabel = intent.range?.label ?? "";
  const period = intent.range ? (/^(the last|[A-Z][a-z]+ \d{4})/.test(rangeLabel) ? ` in ${rangeLabel}` : ` ${rangeLabel}`) : " across all the data";
  if (!rows.length || (shape === "single" && (rows[0][0] === null || rows[0][0] === undefined))) {
    return { text: `No data matched${filters}${period}. Try a longer period or remove a filter.`, chart: { type: "table" } };
  }
  if (shape === "single") {
    return { text: `${metric.label}${filters}${period}: ${fmt(rows[0][0], f)}.`, chart: { type: "number", y: "value", format: f } };
  }
  if (shape === "group") {
    const dim = dimOf(s, intent.dimension!);
    const values = rows.map((r) => Number(r[1]));
    const total = values.reduce((a, b) => a + b, 0);
    const [top, ...rest] = rows;
    const share = metric.additive && total > 0 ? ` (${Math.round((Number(top[1]) / total) * 100)}% of the total shown)` : "";
    const word = intent.order === "asc" ? "lowest" : "highest";
    let text = `${top[0]} has the ${word} ${metric.label.toLowerCase()}${filters}${period}: ${fmt(top[1], f)}${share}.`;
    if (rest.length) text += ` Next: ${rest.slice(0, 2).map((r) => `${r[0]} (${fmt(r[1], f)})`).join(", ")}.`;
    if (rows.length > 3) text += ` ${intent.order === "asc" ? "Highest" : "Lowest"} shown: ${rows.at(-1)![0]} (${fmt(rows.at(-1)![1], f)}).`;
    if (!metric.additive && rows.length > 1) {
      const a = Number(top[1]);
      const b = Number(rows.at(-1)![1]);
      const gap = pctChange(b, a);
      const hi = Math.max(a, b);
      const lo = Math.min(a, b);
      if (lo > 0 && hi / lo >= 1.8) text += ` That's about ${(hi / lo).toFixed(1).replace(/\.0$/, "")}× ${a > b ? rows.at(-1)![0] : `as high for ${rows.at(-1)![0]}`}.`;
      else if (gap !== null && Math.abs(gap) >= 20) text += ` That's ${Math.round(Math.abs(gap))}% ${a > b ? "higher" : "lower"} than ${rows.at(-1)![0]}.`;
      if (intent.order === "desc" && !metric.higherIsBetter) text += ` Lower is better here, so ${top[0]} is where to look first.`;
    }
    return { text: text.replace(/\s+/g, " "), chart: { type: "bar", x: dim.label, y: metric.label, format: f } };
  }
  // series
  const first = rows[0];
  const last = rows.at(-1)!;
  const peak = rows.reduce((a, r) => (Number(r[1]) > Number(a[1]) ? r : a), rows[0]);
  if (intent.grain === "weekday" || intent.grain === "hour") {
    const low = rows.reduce((a, r) => (Number(r[1]) < Number(a[1]) ? r : a), rows[0]);
    const unit = intent.grain === "weekday" ? "day" : "time";
    return { text: `The ${metric.higherIsBetter || metric.additive ? "busiest" : "highest"} ${unit} for ${metric.label.toLowerCase()}${filters}${period} is ${peak[0]} (${fmt(peak[1], f)}${metric.additive ? " in total" : ""}); the lowest is ${low[0]} (${fmt(low[1], f)}).`, chart: { type: "bar", x: intent.grain === "weekday" ? "Day of week" : "Hour", y: metric.label, format: f } };
  }
  const label = { day: "day", week: "week", month: "month" }[intent.grain as "day" | "week" | "month"];
  // The current week or month is usually unfinished, so it's left out of the trend comparison.
  const current = (intent.grain === "month" && String(last[0]) === asOf.slice(0, 7)) || (intent.grain === "week" && Date.parse(`${last[0]}T00:00:00Z`) + 7 * 86_400_000 > Date.parse(`${asOf}T00:00:00Z`));
  const complete = current && rows.length > 2 ? rows.slice(0, -1) : rows;
  const end = complete.at(-1)!;
  const change = pctChange(Number(first[1]), Number(end[1]));
  const dir = change === null ? "" : Math.abs(change) < 3 ? " stayed about the same" : change > 0 ? ` rose ${Math.round(change)}%` : ` fell ${Math.round(Math.abs(change))}%`;
  const lbl = (v: unknown) => (label === "month" ? when(v) : `${label === "week" ? "the week of " : ""}${when(v)}`);
  let text = `${metric.label}${filters} per ${label}${dir}, from ${fmt(first[1], f)} (${lbl(first[0])}) to ${fmt(end[1], f)} (${lbl(end[0])}). The ${metric.higherIsBetter || metric.additive ? "best" : "highest"} ${label} was ${lbl(peak[0])} with ${fmt(peak[1], f)}.`;
  if (current && rows.length > 2) text += ` ${label === "month" ? when(last[0]) : `The ${label} of ${when(last[0])}`} isn't over yet, so it's left out of the comparison.`;
  return { text, chart: { type: "line", x: label.charAt(0).toUpperCase() + label.slice(1), y: metric.label, format: f, partial: current && rows.length > 2 } };
}

/** Every number in an AI-written answer must appear in the result (in some rounding), or it's rejected. */
export function grounded(text: string, rows: Row[]): boolean {
  const allowed = new Set<string>();
  const add = (n: number) => {
    for (const v of [n, Math.round(n), Math.round(n * 10) / 10, Math.round(n * 100) / 100, Math.round(n * 1000) / 10, Math.round(n * 100)]) allowed.add(String(v));
  };
  for (const r of rows) for (const c of r) if (typeof c === "number") add(c);
  else if (typeof c === "string") for (const m of c.match(/\d+(?:\.\d+)?/g) ?? []) allowed.add(String(Number(m)));
  const total = rows.reduce((a, r) => a + (typeof r[1] === "number" ? r[1] : 0), 0);
  add(total);
  for (let i = 0; i <= 31; i++) allowed.add(String(i));
  const nums = text.replace(/,(?=\d{3})/g, "").match(/\d+(?:\.\d+)?/g) ?? [];
  return nums.every((n) => allowed.has(String(Number(n))));
}
