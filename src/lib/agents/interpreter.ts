import type { Dimension, Filter, Grain, Intent, Metric, Range, Semantic } from "../types";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;
const d2s = (t: number) => new Date(t).toISOString().slice(0, 10);
const s2d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-word, case-insensitive match that treats hyphens and spaces alike ("no show" finds "no-show"). */
const wordRe = (phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase.toLowerCase()).replace(/\\-|\s+/g, "[-\\s]?")}(?=$|[^a-z0-9])`, "i");
const pretty = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return `${MON_SHORT[m - 1]} ${d}, ${y}`;
};

export function parseRange(q: string, asOf: string): { range: Range | null; all: boolean } {
  const now = s2d(asOf);
  const mk = (from: number, to: number, label: string): Range => ({ from: d2s(from), to: d2s(to), label });
  const startOfMonth = (t: number) => Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), 1);
  const monday = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
  if (/\b(all time|ever|overall|in total|all data|whole period|since the start)\b/.test(q)) return { range: null, all: true };
  if (/\btoday\b/.test(q)) return { range: mk(now, now + DAY, "today"), all: false };
  if (/\byesterday\b/.test(q)) return { range: mk(now - DAY, now, `yesterday (${pretty(d2s(now - DAY))})`), all: false };
  let m = q.match(/\b(?:last|past|previous|the last|the past)\s+(\d{1,3})\s+(day|week|month)s?\b/);
  if (m) {
    const n = Number(m[1]);
    const from = m[2] === "day" ? now - n * DAY : m[2] === "week" ? now - n * 7 * DAY : Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - n, new Date(now).getUTCDate());
    return { range: mk(from, now, `the last ${n} ${m[2]}${n > 1 ? "s" : ""}`), all: false };
  }
  m = q.match(/\b(last|past|previous|this)\s+(week|month|quarter|year)\b/);
  if (m) {
    const thisPeriod = m[1] === "this";
    if (m[2] === "week") {
      const start = monday(now);
      return { range: thisPeriod ? mk(start, now + DAY, "this week") : mk(start - 7 * DAY, start, `last week (${pretty(d2s(start - 7 * DAY))} – ${pretty(d2s(start - DAY))})`), all: false };
    }
    if (m[2] === "month") {
      const start = startOfMonth(now);
      const prev = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 1, 1);
      return { range: thisPeriod ? mk(start, now + DAY, "this month") : mk(prev, start, `last month (${MONTHS[new Date(prev).getUTCMonth()].replace(/^./, (c) => c.toUpperCase())})`), all: false };
    }
    if (m[2] === "quarter") {
      const qStart = Date.UTC(new Date(now).getUTCFullYear(), Math.floor(new Date(now).getUTCMonth() / 3) * 3, 1);
      const prev = Date.UTC(new Date(qStart).getUTCFullYear(), new Date(qStart).getUTCMonth() - 3, 1);
      return { range: thisPeriod ? mk(qStart, now + DAY, "this quarter") : mk(prev, qStart, "last quarter"), all: false };
    }
    const yStart = Date.UTC(new Date(now).getUTCFullYear(), 0, 1);
    return { range: thisPeriod ? mk(yStart, now + DAY, "this year") : mk(Date.UTC(new Date(now).getUTCFullYear() - 1, 0, 1), yStart, "last year"), all: false };
  }
  m = q.match(new RegExp(`\\b(${MONTHS.join("|")}|${MON_SHORT.map((x) => x.toLowerCase()).join("|")})\\b(?:\\s+(\\d{4}))?`));
  if (m && !/\bmay\b/.test(m[0]) ? m : m && /\b(in|during|for)\s+may\b/.test(q) ? m : null) {
    const idx = Math.max(MONTHS.indexOf(m![1]), MON_SHORT.map((x) => x.toLowerCase()).indexOf(m![1]));
    let year = m![2] ? Number(m![2]) : new Date(now).getUTCFullYear();
    if (!m![2] && Date.UTC(year, idx, 1) > now) year--;
    const from = Date.UTC(year, idx, 1);
    return { range: mk(from, Date.UTC(year, idx + 1, 1), `${MONTHS[idx].replace(/^./, (c) => c.toUpperCase())} ${year}`), all: false };
  }
  return { range: null, all: false };
}

export function parseGrain(q: string): Grain | null {
  if (/\b(day of (the )?week|weekday|weekdays|which day|what day|busiest day|days of the week)\b/.test(q)) return "weekday";
  if (/\b(hour|hours of|time of day|what time|busiest time|by time)\b/.test(q)) return "hour";
  if (/\b(daily|per day|by day|each day|day by day|every day)\b/.test(q)) return "day";
  if (/\b(weekly|per week|by week|each week|every week|week by week)\b/.test(q)) return "week";
  if (/\b(monthly|per month|by month|each month|every month|month by month)\b/.test(q)) return "month";
  if (/\b(trend|trends|over time|trending|growth|growing|grew|changed|change over|history)\b/.test(q)) return "week";
  return null;
}

interface Match {
  item: string;
  length: number;
  index: number;
}

function bestMatch(q: string, entries: { id: string; phrases: string[] }[]): Match | null {
  let best: Match | null = null;
  for (const e of entries) {
    for (const p of e.phrases) {
      const m = q.match(wordRe(p));
      if (m && (!best || p.length > best.length)) best = { item: e.id, length: p.length, index: (m.index ?? 0) + m[1].length };
    }
  }
  return best;
}

export interface Interpretation {
  intent: Intent | null;
  understood: string[];
  followUp: boolean;
  clarify: string | null;
  assumed: string[];
}

const FOLLOW = /^(and|what about|how about|now|only|just|same|instead|also|then|ok|okay|but|break (it|that) down|split (it|that))\b/;
const metricOf = (s: Semantic, id: string) => s.metrics.find((m) => m.id === id)!;
export const dimOf = (s: Semantic, id: string) => s.dimensions.find((d) => d.id === id)!;

/**
 * The Interpreter agent: maps a plain-English question onto the semantic layer (a measure, an optional
 * grouping or time grain, a period, filters, sorting). Because only defined measures can be used, the
 * SQL it leads to can't invent columns or business logic, and a follow-up such as "what about last
 * month?" reuses the previous question.
 */
export function interpret(question: string, s: Semantic, asOf: string, previous?: Intent | null): Interpretation {
  const q = ` ${question.toLowerCase().replace(/[“”"’]/g, "'").replace(/[?!.,;]+/g, " ").replace(/\s+/g, " ").trim()} `;
  const assumed: string[] = [];
  const metricHit = bestMatch(q, s.metrics.map((m) => ({ id: m.id, phrases: m.synonyms })));
  const dimHit = bestMatch(q, s.dimensions.map((d) => ({ id: d.id, phrases: d.synonyms })));
  const { range, all } = parseRange(q, asOf);
  let grain = parseGrain(q);
  const followUp = Boolean(previous) && (FOLLOW.test(q.trim()) || (!metricHit && (Boolean(range) || all || Boolean(dimHit) || Boolean(grain))));

  // Filters: known values of any dimension mentioned in the question ("delivery", "Line B", "Cardiology").
  const filters: Filter[] = [];
  const taken: [number, number][] = metricHit ? [[metricHit.index, metricHit.index + metricHit.length]] : [];
  const candidates = s.dimensions.flatMap((d) => d.values.map((v) => ({ d, v }))).sort((a, b) => b.v.length - a.v.length);
  for (const { d, v } of candidates) {
    if (v.length < 2) continue;
    const m = q.match(wordRe(v));
    if (!m) continue;
    const at = (m.index ?? 0) + m[1].length;
    if (taken.some(([a, b]) => at < b && at + v.length > a)) continue;
    taken.push([at, at + v.length]);
    if (!filters.some((f) => f.dimension === d.id)) filters.push({ dimension: d.id, value: v });
  }

  // Requests for individual records ("list the five longest stays with their dates") aren't totals or breakdowns.
  if (/\b(list|with their|each record|individual|raw rows)\b/.test(q) && !dimHit && !grain) {
    return { intent: null, understood: [], followUp: false, clarify: "I answer with totals, averages and rates, broken down by a grouping or over time. To see individual records, open “Show SQL” on any answer, choose “Edit and run” and change the query.", assumed };
  }

  let metric: Metric | undefined = metricHit ? metricOf(s, metricHit.item) : undefined;
  let dimension: Dimension | undefined = dimHit && !filters.some((f) => f.dimension === dimHit.item && !wordRe(`by ${dimHit.item}`).test(q)) ? dimOf(s, dimHit.item) : undefined;
  if (dimHit && !dimension && /\b(by|per|each|which|what|top|every)\b/.test(q)) dimension = dimOf(s, dimHit.item);
  if (!metric && followUp && previous) metric = metricOf(s, previous.metric);
  if (!metric) {
    if (!dimension && !grain && !filters.length && !range) {
      return { intent: null, understood: [], followUp: false, clarify: `I can answer questions about ${s.metrics.slice(0, 6).map((m) => m.label.toLowerCase()).join(", ")}${s.dimensions.length ? `, broken down by ${s.dimensions.map((d) => d.label.toLowerCase()).join(", ")}` : ""}, over any period. Try one of the suggestions.`, assumed };
    }
    metric = (dimension && s.metrics.find((m) => dimension!.on[m.base])) || s.metrics[0];
    assumed.push(`No measure was named, so I used ${metric.label.toLowerCase()}.`);
  }
  if (dimension && !dimension.on[metric.base]) {
    const alt = metricHit ? null : s.metrics.find((m) => dimension!.on[m.base]);
    if (alt) metric = alt;
    else return { intent: null, understood: [], followUp, clarify: `${dimension.label} isn't recorded for ${metric.label.toLowerCase()}. ${metric.label} can be broken down by ${s.dimensions.filter((d) => d.on[metric!.base]).map((d) => d.label.toLowerCase()).join(", ") || "time"}.`, assumed };
  }

  let order: Intent["order"] = "desc";
  if (/\b(least|lowest|fewest|bottom|smallest|minimum|min|cheapest|shortest)\b/.test(q)) order = "asc";
  if (/\bbest\b/.test(q)) order = metric.higherIsBetter ? "desc" : "asc";
  if (/\bworst\b/.test(q)) order = metric.higherIsBetter ? "asc" : "desc";
  const lim = q.match(/\b(?:top|bottom|best|worst|first)\s+(\d{1,2})\b|\b(\d{1,2})\s+(?:best|worst|most|least|top|biggest|largest|highest|lowest)\b/);
  let limit = lim ? Number(lim[1] ?? lim[2]) : null;
  if (/\bbottom\b/.test(q)) order = "asc";

  let intent: Intent = { metric: metric.id, dimension: dimension?.id ?? null, grain, range, filters, order, limit };
  if (followUp && previous) {
    const keepShape = !dimension && !grain;
    const clear = /\b(all|everything|everyone|any)\b/.test(q) && !filters.length;
    intent = {
      metric: metric.id,
      // "what about delivery only?" after "revenue by channel" narrows to that one value instead of grouping by it.
      dimension: keepShape ? (filters.some((f) => f.dimension === previous.dimension) ? null : previous.dimension) : (dimension?.id ?? null),
      grain: keepShape ? previous.grain : grain,
      range: range ?? (all ? null : previous.range),
      filters: clear ? [] : [...previous.filters.filter((f) => !filters.some((n) => n.dimension === f.dimension)), ...filters],
      order: /\b(least|lowest|fewest|bottom|best|worst|most|highest|top)\b/.test(q) ? order : previous.order,
      limit: limit ?? (keepShape ? previous.limit : null),
    };
    grain = intent.grain;
    limit = intent.limit;
  }
  // Filters must apply to the measure's table; drop any that don't and say so.
  intent.filters = intent.filters.filter((f) => {
    const ok = Boolean(dimOf(s, f.dimension).on[metric!.base]) && f.dimension !== intent.dimension;
    if (!ok && f.dimension !== intent.dimension) assumed.push(`"${f.value}" doesn't apply to ${metric!.label.toLowerCase()}, so it was ignored.`);
    return ok;
  });
  if (intent.grain && !intent.range && !all && intent.grain !== "weekday" && intent.grain !== "hour") {
    intent.range = parseRange(intent.grain === "month" ? " last 6 months " : intent.grain === "day" ? " last 30 days " : " last 12 weeks ", asOf).range;
    assumed.push(`No period was given, so I showed ${intent.range!.label}.`);
  }

  // Start weekly and monthly series on a Monday or the 1st, so the first point isn't a partial period.
  if (intent.range && (intent.grain === "week" || intent.grain === "month")) {
    const from = s2d(intent.range.from);
    const aligned = intent.grain === "week" ? from - ((new Date(from).getUTCDay() + 6) % 7) * DAY : Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth(), 1);
    if (aligned !== from) intent.range = { ...intent.range, from: d2s(intent.grain === "week" ? aligned + 7 * DAY : Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth() + 1, 1)) };
  }

  const understood = [`Measure: ${metric.label}`];
  if (intent.dimension) understood.push(`Grouped by: ${dimOf(s, intent.dimension).label}`);
  if (intent.grain) understood.push(`Over time: ${{ day: "per day", week: "per week", month: "per month", weekday: "by day of week", hour: "by hour of day" }[intent.grain]}`);
  understood.push(`Period: ${intent.range ? `${intent.range.label}` : "all data"}`);
  for (const f of intent.filters) understood.push(`Only: ${dimOf(s, f.dimension).label} = ${f.value}`);
  if (intent.limit) understood.push(`${intent.order === "asc" ? "Bottom" : "Top"} ${intent.limit}`);
  return { intent, understood, followUp, clarify: null, assumed };
}
