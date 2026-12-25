"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Answer, DatasetInfo } from "@/lib/types";
import { btnPrimary, card, input } from "../ui";
import { Turn } from "./Turn";

const SAMPLES = [
  { id: "restaurant", icon: "🍽️", name: "Restaurant", blurb: "Orders, dishes, servers" },
  { id: "factory", icon: "🏭", name: "Factory", blurb: "Production, scrap, downtime" },
  { id: "hospital", icon: "🏥", name: "Hospital", blurb: "Appointments, admissions" },
];

type Source = { dataset: string } | { csv: string; csvName: string };

export function Workspace() {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [source, setSource] = useState<Source>({ dataset: "restaurant" });
  const [upload, setUpload] = useState<DatasetInfo | null>(null);
  const [turns, setTurns] = useState<Answer[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const info = "dataset" in source ? datasets.find((d) => d.id === source.dataset) : upload;

  useEffect(() => {
    fetch("/api/v1/datasets")
      .then((r) => r.json())
      .then((j: { data?: DatasetInfo[] }) => setDatasets(j.data ?? []))
      .catch(() => setError("Couldn't load the sample databases."))
      .finally(() => {
        document.documentElement.dataset.ready = "1";
      });
    const d = new URLSearchParams(window.location.search).get("dataset");
    if (d && SAMPLES.some((s) => s.id === d)) setSource({ dataset: d });
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length]);

  const post = useCallback(
    async (path: string, body: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...source, ...body }) });
        const j = (await res.json()) as { data?: Answer; error?: { message: string } };
        if (!res.ok || !j.data) throw new Error(j.error?.message ?? `Request failed (${res.status})`);
        setTurns((t) => [...t, j.data!]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      } finally {
        setBusy(false);
      }
    },
    [source],
  );

  const askQ = (question: string) => {
    if (!question.trim() || busy) return;
    const last = [...turns].reverse().find((t) => t.status === "answered");
    setQ("");
    post("/api/v1/ask", { question: question.trim(), previous: last?.intent ?? null, previousSql: last?.sql ?? null });
  };
  const runSql = (sql: string) => post("/api/v1/sql", { sql });

  const choose = (id: string) => {
    setSource({ dataset: id });
    setTurns([]);
    setError(null);
    window.history.replaceState(null, "", `/app?dataset=${id}`);
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2_000_000) return setError(`${f.name} is larger than 2 MB.`);
    f.text().then(async (text) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/v1/inspect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv: text, csvName: f.name }) });
        const j = (await res.json()) as { data?: DatasetInfo; error?: { message: string; details?: unknown } };
        if (!res.ok || !j.data) throw new Error(j.error?.message ?? "Couldn't read that CSV.");
        setSource({ csv: text, csvName: f.name });
        setUpload(j.data);
        setTurns([]);
        window.history.replaceState(null, "", "/app");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't read that CSV.");
      } finally {
        setBusy(false);
        e.target.value = "";
      }
    });
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[280px_1fr]">
      <aside className="space-y-4">
        <section className={`${card} p-4`}>
          <h2 className="text-sm font-semibold text-slate-900">Data</h2>
          <div className="mt-3 grid gap-2">
            {SAMPLES.map((s) => (
              <button key={s.id} type="button" onClick={() => choose(s.id)} data-dataset={s.id} className={`flex items-center gap-3 rounded-lg border p-2.5 text-left text-sm transition ${"dataset" in source && source.dataset === s.id ? "border-indigo-600 bg-indigo-50" : "border-slate-200 hover:border-indigo-400"}`}>
                <span className="text-xl" aria-hidden="true">
                  {s.icon}
                </span>
                <span>
                  <span className="block font-semibold text-slate-900">{s.name}</span>
                  <span className="text-xs text-slate-500">{s.blurb} · sample</span>
                </span>
              </button>
            ))}
            <label className={`block cursor-pointer rounded-lg border border-dashed p-2.5 text-sm ${"csv" in source ? "border-indigo-600 bg-indigo-50" : "border-slate-300 hover:border-indigo-400"}`}>
              <span className="font-semibold text-slate-900">📄 Upload a CSV</span>
              <span className="block text-xs text-slate-500">{"csv" in source ? source.csvName : "Up to 2 MB. Not stored."}</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} aria-label="Upload CSV" />
            </label>
          </div>
        </section>
        {info && (
          <section className={`${card} hidden p-4 lg:block`} data-testid="schema">
            <h2 className="text-sm font-semibold text-slate-900">Tables</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {info.tables.map((t) => (
                <li key={t.name}>
                  <details>
                    <summary className="cursor-pointer font-mono text-xs font-semibold text-slate-800">
                      {t.name} <span className="font-sans font-normal text-slate-400">· {t.rows.toLocaleString("en-US")} rows</span>
                    </summary>
                    <p className="mt-1 text-xs text-slate-500">{t.description}</p>
                    <ul className="mt-1 space-y-0.5 pl-2 font-mono text-[11px] text-slate-600">
                      {t.columns.map((c) => (
                        <li key={c.name}>
                          {c.name} <span className="text-slate-400">{c.type.toLowerCase()}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
            {info.metrics.length > 0 && (
              <>
                <h2 className="mt-4 text-sm font-semibold text-slate-900">Measures you can ask about</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{info.metrics.map((m) => m.label).join(" · ")}</p>
                <h2 className="mt-3 text-sm font-semibold text-slate-900">Break down by</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{[...info.dimensions.map((d) => d.label), "day", "week", "month", "day of week"].join(" · ")}</p>
              </>
            )}
          </section>
        )}
      </aside>

      <section className="min-w-0">
        <div className={`${card} p-5`}>
          <h1 className="text-xl font-bold text-slate-900">{info ? info.name : "Ask your data"}</h1>
          <p className="mt-1 text-sm text-slate-600">{info?.description ?? "Loading…"} Ask in plain English; every answer shows the exact SQL.</p>
        </div>
        <ol className="mt-6 space-y-6" aria-live="polite">
          {turns.map((t, i) => (
            <Turn key={i} a={t} onRunSql={runSql} onAsk={askQ} busy={busy} />
          ))}
        </ol>
        {busy && <p className="dp-pulse mt-4 text-sm font-semibold text-slate-600">Thinking: reading the schema, writing SQL, checking it, running it…</p>}
        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert" data-testid="error">
            {error}
          </div>
        )}
        <div ref={endRef} />
        <div className="sticky bottom-0 mt-6 bg-gradient-to-t from-[#f7f8f6] via-[#f7f8f6] to-transparent pb-4 pt-6">
          {info && (
            <div className={`mb-3 flex-wrap gap-2 ${turns.length ? "hidden sm:flex" : "flex"}`} data-testid="suggestions">
              {info.suggestions.slice(0, turns.length ? 3 : 6).map((s) => (
                <button key={s} type="button" disabled={busy} onClick={() => askQ(s)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 hover:border-indigo-500 hover:text-indigo-800 disabled:opacity-50">
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              askQ(q);
            }}
          >
            <input className={`${input} py-3`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={turns.length ? "Ask a follow-up, e.g. “what about last month?”" : "Ask a question about this data…"} aria-label="Question" maxLength={500} />
            <button className={`${btnPrimary} shrink-0 px-5`} disabled={busy || !q.trim()}>
              Ask
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
