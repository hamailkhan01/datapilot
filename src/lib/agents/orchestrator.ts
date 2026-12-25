import type { Loaded } from "../db/datasets";
import { query, type Row } from "../db/engine";
import { guardSql, MAX_ROWS, SqlGuardError } from "../db/guard";
import type { Answer, Chart, Intent, Step } from "../types";
import { aiMode, answerWithAI, schemaText, sqlWithAI, type Env } from "./ai";
import { analyze, grounded } from "./analyst";
import { interpret } from "./interpreter";
import { buildSql, IntentError } from "./sqlwriter";

export interface AskInput {
  question: string;
  previous?: Intent | null;
  previousSql?: string | null;
}

const isPeriod = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(v);

/** Chart for any result shape (used for AI-written and hand-edited SQL). */
export function inferChart(columns: string[], rows: Row[]): Chart {
  if (rows.length === 1 && columns.length === 1 && typeof rows[0][0] === "number") return { type: "number", y: columns[0] };
  if (columns.length === 2 && rows.length > 1 && rows.every((r) => typeof r[1] === "number" || r[1] === null)) return { type: isPeriod(rows[0][0]) ? "line" : "bar", x: columns[0], y: columns[1] };
  return { type: "table" };
}

function run(loaded: Loaded, sql: string, params: Parameters<typeof query>[2] = []) {
  const db = loaded.open();
  try {
    const out = query(db, guardSql(sql, loaded.tables), params);
    const truncated = out.rows.length > MAX_ROWS;
    return { ...out, rows: out.rows.slice(0, MAX_ROWS), truncated };
  } finally {
    db.close();
  }
}

const describeRows = (columns: string[], rows: Row[]) => (rows.length === 1 && columns.length === 1 ? `Result: ${rows[0][0]}.` : `${rows.length} row${rows.length === 1 ? "" : "s"} returned.`);

/**
 * Answers one question about a dataset. Interpreter -> SQL writer -> SQL guard -> Runner -> Analyst.
 * The rule-based semantic layer goes first; an AI model (if configured) only writes SQL for questions the
 * rules can't map, and only writes answer text that passes the number check.
 */
export async function ask(input: AskInput, loaded: Loaded, deps: { env?: Env; fetch?: typeof fetch } = {}): Promise<Answer> {
  const env = deps.env ?? process.env;
  const ai = aiMode(env) !== "rules";
  const s = loaded.semantic;
  const asOf = loaded.info.asOf;
  const steps: Step[] = [{ agent: "schema", label: "Read the schema", detail: `${loaded.tables.length} table${loaded.tables.length > 1 ? "s" : ""}, ${s.metrics.length} defined measures, ${s.dimensions.length} groupings.`, mode: "rules" }];
  const base = { question: input.question, columns: [] as string[], rows: [] as Row[], truncated: false, suggestions: loaded.info.suggestions.slice(0, 3) };
  const interp = interpret(input.question, s, asOf, input.previous);

  if (interp.intent) {
    steps.push({ agent: "interpreter", label: "Understood the question", detail: [interp.followUp ? "Follow-up to the last question." : "", ...interp.understood, ...interp.assumed].filter(Boolean).join(" · "), mode: "rules" });
    try {
      const built = buildSql(interp.intent, s);
      steps.push({ agent: "sql-writer", label: "Wrote the SQL", detail: "Built from the defined measures, with values passed as parameters.", mode: "rules" });
      const out = run(loaded, built.sql, built.params);
      steps.push({ agent: "guard", label: "Checked the SQL", detail: "Single read-only SELECT on known tables, row cap applied, run on a throwaway copy of the data.", mode: "rules" });
      steps.push({ agent: "runner", label: "Ran the query", detail: `${out.rows.length} row${out.rows.length === 1 ? "" : "s"}.`, mode: "rules" });
      const { text, chart } = analyze(interp.intent, s, built.shape, out.rows, asOf);
      let finalText = text;
      let mode: Answer["mode"] = "rules";
      if (ai && out.rows.length) {
        try {
          const t = await answerWithAI(input.question, out.columns, out.rows, env, deps.fetch);
          if (grounded(t, out.rows)) {
            finalText = t;
            mode = "ai";
          }
        } catch {
          // keep the rule-based answer
        }
      }
      steps.push({ agent: "analyst", label: "Wrote the answer", detail: mode === "ai" ? "AI-written, checked so every number appears in the result." : "Written from the result rows only.", mode });
      const notes = interp.assumed.length ? ` (${interp.assumed.join(" ")})` : "";
      return { ...base, status: "answered", text: finalText + notes, intent: interp.intent, understood: interp.understood, sql: built.display, columns: out.columns, rows: out.rows, chart, steps, mode, truncated: out.truncated };
    } catch (e) {
      if (!(e instanceof IntentError)) throw e;
      steps.push({ agent: "sql-writer", label: "Couldn't build a query", detail: e.message, mode: "rules" });
      return { ...base, status: "clarify", text: e.message, intent: interp.intent, understood: interp.understood, sql: null, chart: { type: "table" }, steps, mode: "rules" };
    }
  }

  if (!ai) {
    steps.push({ agent: "interpreter", label: "Didn't recognise the question", detail: "No defined measure or grouping matched.", mode: "rules" });
    return { ...base, status: "clarify", text: interp.clarify ?? "I didn't understand that question.", intent: null, understood: [], sql: null, chart: { type: "table" }, steps, mode: "rules" };
  }

  // AI fallback: the model writes SQL from the schema; the guard and runner treat it like any other query.
  steps.push({ agent: "interpreter", label: "Passed to the AI", detail: "The rules didn't recognise the question, so an AI model wrote the SQL.", mode: "ai" });
  const schema = schemaText(loaded.info.tables, s);
  let feedback: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { sql } = await sqlWithAI(input.question, schema, asOf, input.previousSql ?? null, feedback, env, deps.fetch);
      const out = run(loaded, sql);
      steps.push({ agent: "sql-writer", label: "AI wrote the SQL", detail: attempt ? "Second attempt, after the first query failed." : "From the schema and business definitions.", mode: "ai" });
      steps.push({ agent: "guard", label: "Checked the SQL", detail: "Single read-only SELECT on known tables, row cap applied.", mode: "rules" });
      let text = describeRows(out.columns, out.rows);
      let mode: Answer["mode"] = "rules";
      try {
        const t = await answerWithAI(input.question, out.columns, out.rows, env, deps.fetch);
        if (grounded(t, out.rows)) {
          text = t;
          mode = "ai";
        }
      } catch {
        // fall back to the plain description
      }
      steps.push({ agent: "analyst", label: "Wrote the answer", detail: mode === "ai" ? "AI-written, checked against the result." : "Plain description of the result.", mode });
      return { ...base, status: "answered", text, intent: null, understood: ["Answered with AI-written SQL"], sql, columns: out.columns, rows: out.rows, chart: inferChart(out.columns, out.rows), steps, mode: "ai", truncated: out.truncated };
    } catch (e) {
      feedback = e instanceof Error ? e.message : "error";
      if (!(e instanceof SqlGuardError) && !/no such|syntax|ambiguous|misuse/i.test(feedback)) break;
    }
  }
  steps.push({ agent: "guard", label: "Rejected the AI query", detail: feedback ?? "The AI couldn't write a valid query.", mode: "rules" });
  return { ...base, status: "clarify", text: interp.clarify ?? "I couldn't answer that from this data. Try rephrasing, or pick a suggestion.", intent: null, understood: [], sql: null, chart: { type: "table" }, steps, mode: "rules" };
}

/** Runs SQL someone edited by hand, through the same guard. */
export function runCustom(sql: string, loaded: Loaded): Answer {
  const out = run(loaded, sql);
  return {
    question: "Custom SQL",
    status: "answered",
    text: describeRows(out.columns, out.rows),
    intent: null,
    understood: ["Your own SQL"],
    sql,
    columns: out.columns,
    rows: out.rows,
    chart: inferChart(out.columns, out.rows),
    steps: [
      { agent: "guard", label: "Checked the SQL", detail: "Single read-only SELECT on known tables, row cap applied, run on a throwaway copy of the data.", mode: "rules" },
      { agent: "runner", label: "Ran the query", detail: `${out.rows.length} rows.`, mode: "rules" },
    ],
    mode: "rules",
    truncated: out.truncated,
    suggestions: [],
  };
}
