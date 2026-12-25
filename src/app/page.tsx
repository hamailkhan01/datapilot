import Link from "next/link";
import { Badge, btnPrimary, btnSecondary, card, Footer, Nav } from "@/components/ui";

const AGENTS = [
  { icon: "🗂️", name: "Schema reader", text: "Knows the tables and a semantic layer of agreed business measures, so “revenue” or “no-show rate” means the same thing every time." },
  { icon: "🧠", name: "Interpreter", text: "Turns the question into a measure, a breakdown, a date range and filters. Follow-ups like “what about last month?” keep the context. Vague questions get a clarifying question back." },
  { icon: "✍️", name: "SQL writer", text: "Writes the query from the semantic layer. When the rules can't map a question and an AI key is set, the model writes the SQL instead." },
  { icon: "🛡️", name: "Guard", text: "Allows one read-only SELECT on known tables. Blocks writes, schema changes, hidden tables, cross joins and runaway queries, and caps the rows." },
  { icon: "▶️", name: "Runner", text: "Runs the query on a throwaway copy of the database, so nothing can change the real data." },
  { icon: "📊", name: "Analyst", text: "Picks the chart and writes the answer from the result rows only. AI-written answers are rejected if they contain a number that isn't in the result." },
];

const SECTORS = [
  { icon: "🍽️", id: "restaurant", name: "Restaurants", q: "Which dish made the most money last month?" },
  { icon: "🏭", id: "factory", name: "Factories", q: "Which machine had the most downtime last month?" },
  { icon: "🏥", id: "hospital", name: "Hospitals", q: "Which department has the highest no-show rate?" },
];

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <section className="mx-auto max-w-6xl px-4 pb-12 pt-14">
          <div className="max-w-3xl">
            <Badge tone="blue">Talk-to-your-data AI agent</Badge>
            <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight text-slate-900 sm:text-5xl">
              Ask your data a question. <span className="text-indigo-700">Get the answer, the chart and the SQL.</span>
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-slate-600">
              Managers shouldn&apos;t wait days for a report. DataPilot turns plain-English questions into safe, read-only SQL, runs it and explains the result. Every answer shows the exact query, so the numbers can be checked, not just trusted.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app?dataset=restaurant" className={btnPrimary}>
                Try it with a sample database
              </Link>
              <Link href="/docs" className={btnSecondary}>
                Use the API
              </Link>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-12">
          <div className="grid gap-4 sm:grid-cols-3">
            {SECTORS.map((s) => (
              <Link key={s.id} href={`/app?dataset=${s.id}`} className={`${card} p-5 transition hover:border-indigo-400`}>
                <span className="text-3xl" aria-hidden="true">
                  {s.icon}
                </span>
                <h2 className="mt-2 font-semibold text-slate-900">{s.name}</h2>
                <p className="mt-1 text-sm italic text-slate-600">&ldquo;{s.q}&rdquo;</p>
                <span className="mt-3 inline-block text-sm font-semibold text-indigo-700">Ask it →</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-12">
            <h2 className="text-2xl font-bold text-slate-900">Six agents behind every answer</h2>
            <p className="mt-2 text-slate-600">Open “How it was answered” on any answer to see what each one did.</p>
            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {AGENTS.map((a, i) => (
                <li key={a.name} className={`${card} p-5`}>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl" aria-hidden="true">
                      {a.icon}
                    </span>
                    <span className="text-xs font-semibold text-slate-400">STEP {i + 1}</span>
                  </div>
                  <h3 className="mt-2 font-semibold text-slate-900">{a.name}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{a.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12">
          <div className="rounded-2xl bg-indigo-800 p-8 text-white sm:p-10">
            <h2 className="text-2xl font-bold">Bring your own spreadsheet</h2>
            <p className="mt-2 max-w-2xl text-indigo-100">Upload a CSV export from any system. DataPilot detects numbers, dates and categories, builds the measures and suggests questions to start with. The file is used for your questions and not stored.</p>
            <Link href="/app" className="mt-6 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50">
              Upload a CSV
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
