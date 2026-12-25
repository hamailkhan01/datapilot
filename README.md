# DataPilot: ask your business data in plain English

Most managers can't write SQL, and the data team has a queue. So simple questions ("which dish made the most money last month?", "which machine keeps breaking down?", "which clinic has the most no-shows?") wait days for a report. DataPilot is a talk-to-your-data agent: type the question, get the answer, a chart and **the exact SQL behind it**, so the numbers can be checked instead of just trusted.

It is built the way companies deploy these agents safely: a **semantic layer** of agreed business measures, a **read-only SQL guard**, queries run on a **throwaway copy** of the data, and an answer writer that **can't invent numbers**.

**Live demo:** https://datapilot-xi.vercel.app

![Asking the restaurant database which dishes made the most revenue](docs/screenshots/answer.png)

## Three industries, plus your own CSV

| Sample database (fictional) | Tables | Try asking |
|---|---|---|
| 🍽️ **Saffron Table** (restaurant) | menu_items, staff, orders, order_items (55k lines) | "Which dish made the most money last month?", "Revenue per week", "Average order value by server" |
| 🏭 **Northfield Components** (factory) | machines, production_runs, downtime_events | "Which machine had the most downtime last month?", "Scrap rate by shift", "Downtime hours by reason" |
| 🏥 **St. Aurelia General** (hospital operations, anonymous) | departments, appointments, admissions | "Which department has the highest no-show rate?", "Average wait time by department", "Readmission rate by age group" |

Each sample has real patterns planted in it for the agent to find (a dish that leads revenue, a press with hydraulic leaks, a night shift with high scrap, a clinic with no-shows, readmissions among patients over 75). **Upload a CSV** from any system and DataPilot detects numbers, dates and categories, builds the measures and suggests questions. Uploads are used for your questions and not stored.

## The agents

| # | Agent | What it does |
|---|---|---|
| 1 | **Schema reader** | Knows the tables and a semantic layer: each measure (revenue, scrap rate, no-show rate, length of stay…) has one agreed formula, its synonyms, and which groupings it can be split by. |
| 2 | **Interpreter** | Maps the question to a measure, a grouping or time grain, a period ("last month", "this quarter", "in October", "last 30 days"), filters ("delivery", "Line B", "Cardiology") and sorting ("top 5", "worst"). Follow-ups such as "what about last month?" or "delivery only?" reuse the previous question. Vague questions get a clarifying answer with suggestions instead of a guess. |
| 3 | **SQL writer** | Builds the query from the semantic layer, with values passed as parameters. It refuses splits that would double-count (for example guests by dish, when one order has several dishes). With an AI key, questions the rules can't map are written by the model instead, with one retry if the query fails. |
| 4 | **Guard** | One `SELECT`/`WITH` statement only; no writes, `PRAGMA`, `ATTACH` or system tables; known tables only; no comma, cross or natural joins, every `JOIN` needs `ON`; at most 4 joins; no recursive queries; 500-row cap. Applies to rule-written, AI-written and hand-edited SQL alike. |
| 5 | **Runner** | Runs the query on a fresh in-memory copy of the database (SQLite via sql.js), so even a missed write could not change the real data. |
| 6 | **Analyst** | Picks the chart (number, bar or line), names the leader and its share, the trend and the peak, and leaves out an unfinished week or month. With an AI key the model rewrites the answer, and **it's rejected if it contains a number that isn't in the result**. |

Every answer has **Show SQL** (copy it, or edit and re-run it through the same guard), the **data table** with CSV download, and **How it was answered**, the trace of all six agents.

## Screenshots

| Weekly trend with the SQL | Agent trace |
|---|---|
| ![SQL](docs/screenshots/sql.png) | ![Agent trace](docs/screenshots/factory-steps.png) |

| Follow-up questions | Mobile |
|---|---|
| ![Follow-up](docs/screenshots/hospital-followup.png) | ![Mobile](docs/screenshots/mobile.png) |

## API

Documented at `/docs` and in OpenAPI 3.1 at `/api/v1/openapi.json`.

```bash
curl -X POST https://YOUR-DEPLOYMENT/api/v1/ask -H "content-type: application/json" \
  -d '{"dataset":"factory","question":"Which machine had the most downtime last month?"}'

curl -X POST https://YOUR-DEPLOYMENT/api/v1/sql -H "content-type: application/json" \
  -d '{"dataset":"hospital","sql":"SELECT visit_type, COUNT(*) AS n FROM appointments GROUP BY 1"}'
```

Send `csv` (a string) instead of `dataset` to ask about your own data, and `POST /api/v1/inspect` to see what DataPilot detected in it. Errors share one shape (`{ "error": { "code", "message", "requestId" } }`); unsafe SQL returns `sql_rejected` with the reason.

## Tech stack

Next.js 15, React 19, TypeScript, Tailwind CSS 4, SQLite in WebAssembly (sql.js), Zod, Vitest, Playwright, GitHub Actions. No database server is needed: sample databases are generated on start-up and every query runs on a throwaway copy. Charts are hand-drawn SVG.

```
src/lib/agents/   interpreter, sqlwriter, analyst, ai, orchestrator
src/lib/db/       guard (read-only SQL checks), engine (sql.js), samples (3 generated databases + semantic layers), datasets (CSV loader)
src/app/api/v1/   ask, sql, inspect, datasets, datasets/[id], health, openapi.json
src/components/   workspace: chat, answer cards, charts, SQL editor, schema explorer
```

## Tests

```bash
npm run lint && npm run typecheck
npm test                              # 45 unit and API tests
npm run build && npm run test:e2e     # 9 browser tests
```

The tests cover:
- **The guard:** writes, stacked statements, comment tricks, hidden tables, cartesian and runaway joins, and keywords inside strings that must not trip it.
- **Understanding:** date ranges, time grains, filters as parameters, follow-ups, clarifying questions and the double-count check.
- **Answers:** every suggested question in every sample is answered, and the planted patterns are found on any date (the samples are generated relative to today).
- **AI mode (mocked):** AI-written SQL goes through the guard, unsafe AI SQL is retried once and then refused, an AI answer with a made-up number is rejected, and an AI outage falls back to the rules.
- **CSV upload, custom SQL, the row cap and the API** (validation, error codes, rate limits).

## Deploy

Import the repo in Vercel. No settings are needed. To let an AI handle unusual questions and write answers, optionally add `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`.

## Known limits

- Without an AI key, questions must be about a defined measure (the sidebar lists them). Unusual questions get a clarifying answer with suggestions.
- The sample databases are generated, not real. A production version would connect read-only to the company's warehouse (Postgres, BigQuery, Snowflake) with the same semantic layer and guard, plus per-user permissions.
- Uploads are limited to 2 MB and 50,000 rows and are not stored between requests.

> Portfolio project by Hamail Khan. The sample databases are fictional.
