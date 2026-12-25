import type { Metadata } from "next";
import { card, Footer, Nav } from "@/components/ui";

export const metadata: Metadata = { title: "API docs | DataPilot" };
const code = "block overflow-x-auto rounded-lg bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100";

export default function Docs() {
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-4xl space-y-8 px-4 py-10">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">API docs</h1>
          <p className="mt-2 text-slate-600">
            DataPilot is a JSON API. No key is needed; requests are rate-limited per IP. Full schema: <a className="font-semibold text-indigo-800 underline" href="/api/v1/openapi.json">/api/v1/openapi.json</a> (OpenAPI 3.1).
          </p>
        </div>
        <section className={`${card} p-6`}>
          <h2 className="text-lg font-semibold text-slate-900">POST /api/v1/ask</h2>
          <p className="mt-1 text-sm text-slate-600">Ask about a sample database (<code>restaurant</code>, <code>factory</code>, <code>hospital</code>) or send your own CSV as a string. For a follow-up, send back the previous answer&apos;s <code>intent</code> as <code>previous</code>.</p>
          <pre className={`${code} mt-3`}>{`curl -X POST https://YOUR-DEPLOYMENT/api/v1/ask \\
  -H "content-type: application/json" \\
  -d '{"dataset": "factory", "question": "Which machine had the most downtime last month?"}'`}</pre>
          <pre className={`${code} mt-3`}>{`{
  "data": {
    "status": "answered",
    "text": "Press 4 has the highest downtime last month (November): 42.8 h ...",
    "understood": ["Downtime (hours)", "by machine", "November 2026"],
    "sql": "SELECT m.name AS machine, ROUND(SUM(d.minutes) / 60.0, 2) AS downtime ...",
    "columns": ["machine", "downtime"],
    "rows": [["Press 4", 42.82], ["Press 2", 10.67], ...],
    "chart": { "type": "bar", "x": "machine", "y": "downtime", "format": "hours" },
    "intent": { "metric": "downtime", "dimension": "machine", ... },
    "steps": [ { "agent": "guard", "label": "Safety check", "detail": "One read-only SELECT ..." } ]
  }
}`}</pre>
          <p className="mt-3 text-sm text-slate-600">If a question is too vague, <code>status</code> is <code>clarify</code> and <code>suggestions</code> lists questions it can answer.</p>
        </section>
        <section className={`${card} p-6`}>
          <h2 className="text-lg font-semibold text-slate-900">POST /api/v1/sql</h2>
          <p className="mt-1 text-sm text-slate-600">Run your own SQL. It goes through the same guard: one SELECT or WITH, known tables only, no writes, at most 4 joins, 500 rows.</p>
          <pre className={`${code} mt-3`}>{`curl -X POST https://YOUR-DEPLOYMENT/api/v1/sql \\
  -H "content-type: application/json" \\
  -d '{"dataset": "hospital", "sql": "SELECT visit_type, COUNT(*) AS n FROM appointments GROUP BY 1"}'`}</pre>
          <p className="mt-3 text-sm text-slate-600">Rejected SQL returns <code>400</code> with code <code>sql_rejected</code> and the reason.</p>
        </section>
        <section className={`${card} p-6`}>
          <h2 className="text-lg font-semibold text-slate-900">Other endpoints</h2>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
            <li><code>GET /api/v1/datasets</code>: sample databases with tables, measures and suggested questions</li>
            <li><code>GET /api/v1/datasets/&#123;id&#125;</code>: one sample database</li>
            <li><code>POST /api/v1/inspect</code>: send a CSV, get its columns, detected measures and starter questions</li>
            <li><code>GET /api/v1/health</code>: status and whether AI is on</li>
            <li><code>GET /api/v1/openapi.json</code>: OpenAPI 3.1 schema</li>
          </ul>
          <p className="mt-3 text-sm text-slate-600">Optional server setting: <code>ANTHROPIC_API_KEY</code> or <code>OPENAI_API_KEY</code>. With a key, the model writes SQL for questions the rules can&apos;t map (still checked by the guard) and rewrites answers (rejected if they contain a number not in the result). Without one, the rule-based agents answer everything.</p>
        </section>
      </main>
      <Footer />
    </>
  );
}
