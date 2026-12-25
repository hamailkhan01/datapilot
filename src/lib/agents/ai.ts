import { z } from "zod";
import type { Row } from "../db/engine";
import type { Semantic, TableInfo } from "../types";

export type Env = Record<string, string | undefined>;
export type Mode = "anthropic" | "openai" | "rules";

export function aiMode(env: Env): Mode {
  if (env.AI_PROVIDER === "openai" && env.OPENAI_API_KEY) return "openai";
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  if (env.OPENAI_API_KEY) return "openai";
  return "rules";
}

async function call(system: string, user: string, env: Env, f: typeof fetch): Promise<string> {
  const mode = aiMode(env);
  const res =
    mode === "anthropic"
      ? await f("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model: env.ANTHROPIC_MODEL || "claude-haiku-5-5", max_tokens: 700, system, messages: [{ role: "user", content: user }] }), signal: AbortSignal.timeout(20_000) })
      : await f("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: JSON.stringify({ model: env.OPENAI_MODEL || "gpt-4o-mini", response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${mode} ${res.status}`);
  const d = (await res.json()) as { content?: { type: string; text?: string }[]; choices?: { message?: { content?: string } }[] };
  const raw = mode === "anthropic" ? d.content?.find((b) => b.type === "text")?.text ?? "" : d.choices?.[0]?.message?.content ?? "";
  return raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
}

export function schemaText(tables: TableInfo[], s: Semantic): string {
  const t = tables.map((x) => `TABLE ${x.name} -- ${x.description} (${x.rows} rows)\n  ${x.columns.map((c) => `${c.name} ${c.type}${c.sample[0] ? ` e.g. ${JSON.stringify(c.sample[0])}` : ""}`).join("\n  ")}`).join("\n");
  const m = s.metrics.map((x) => `- ${x.label}: ${x.sql} FROM ${s.bases[x.base].from} ${x.joins.map((j) => s.bases[x.base].joins[j]).join(" ")}`).join("\n");
  return `${t}\n\nBUSINESS DEFINITIONS (use these formulas):\n${m}`;
}

const SqlSchema = z.object({ sql: z.string().min(10).max(4000), explanation: z.string().max(400).optional() });

/** AI SQL writer, used only when the rule-based interpreter can't map the question. The guard still checks its SQL. */
export async function sqlWithAI(question: string, schema: string, asOf: string, previousSql: string | null, feedback: string | null, env: Env, f: typeof fetch = fetch) {
  const system = `You write one read-only SQLite SELECT query that answers a business question. Use only the tables and columns given. Timestamps are TEXT 'YYYY-MM-DD HH:MM'; today is ${asOf}. Prefer the business definitions. Always use JOIN ... ON. Name result columns clearly (first column the label or period, then the numbers). If the question can't be answered from this data, reply with sql "SELECT 'not available' AS answer". Reply with JSON {"sql": string, "explanation": string}.`;
  const user = `SCHEMA:\n${schema}\n\nQUESTION: ${question}${previousSql ? `\n\nPREVIOUS QUERY (for follow-ups):\n${previousSql}` : ""}${feedback ? `\n\nYOUR LAST QUERY FAILED: ${feedback}. Fix it.` : ""}`;
  return SqlSchema.parse(JSON.parse(await call(system, user, env, f)));
}

/** AI answer writer: 1-3 plain sentences from the result rows. The caller checks every number against the rows. */
export async function answerWithAI(question: string, columns: string[], rows: Row[], env: Env, f: typeof fetch = fetch): Promise<string> {
  const system = "You explain a query result to a busy manager in 1-3 plain sentences. Use only the numbers in the result, copied exactly (you may round them). Lead with the direct answer. Reply with JSON {\"answer\": string}.";
  const user = `QUESTION: ${question}\nCOLUMNS: ${columns.join(", ")}\nROWS (first 30):\n${rows.slice(0, 30).map((r) => r.join(" | ")).join("\n")}`;
  const parsed = z.object({ answer: z.string().min(5).max(800) }).parse(JSON.parse(await call(system, user, env, f)));
  return parsed.answer.trim();
}
