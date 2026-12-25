"use client";

import { useState } from "react";
import type { Answer } from "@/lib/types";
import { Badge, btnSecondary, card, input } from "../ui";
import { ResultChart } from "./Charts";

const ICON: Record<string, string> = { schema: "🗂️", interpreter: "🧠", "sql-writer": "✍️", guard: "🛡️", runner: "▶️", analyst: "📊" };

function csv(columns: string[], rows: Answer["rows"]) {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  return [columns, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export function Turn({ a, onRunSql, onAsk, busy }: { a: Answer; onRunSql: (sql: string) => void; onAsk: (q: string) => void; busy: boolean }) {
  const [show, setShow] = useState<"none" | "sql" | "data" | "steps">("none");
  const [editing, setEditing] = useState(false);
  const [sql, setSql] = useState(a.sql ?? "");
  const [copied, setCopied] = useState(false);
  const toggle = (v: typeof show) => setShow(show === v ? "none" : v);
  return (
    <li className="space-y-3" data-testid="turn" data-status={a.status}>
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-700 px-4 py-2 text-sm text-white">{a.question}</div>
      </div>
      <div className={`${card} p-5`}>
        <p className={`text-[15px] leading-relaxed ${a.status === "answered" ? "text-slate-900" : "text-amber-900"}`} data-testid="answer-text">
          {a.status !== "answered" && <span className="mr-1">🤔</span>}
          {a.text}
        </p>
        {a.understood.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1" aria-label="How DataPilot read the question">
            {a.understood.map((u) => (
              <Badge key={u} tone="violet">
                {u}
              </Badge>
            ))}
            {a.mode === "ai" && <Badge tone="blue">AI</Badge>}
          </div>
        )}
        {a.status === "answered" && (
          <div className="mt-4">
            <ResultChart chart={a.chart} rows={a.rows} columns={a.columns} />
          </div>
        )}
        {a.status !== "answered" && a.suggestions.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {a.suggestions.map((s) => (
              <button key={s} type="button" className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-sm text-indigo-800 hover:bg-indigo-100" onClick={() => onAsk(s)} disabled={busy}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {a.sql && (
            <button type="button" className={btnSecondary} onClick={() => toggle("sql")} aria-expanded={show === "sql"}>
              {show === "sql" ? "Hide SQL" : "Show SQL"}
            </button>
          )}
          {a.rows.length > 0 && (
            <button type="button" className={btnSecondary} onClick={() => toggle("data")} aria-expanded={show === "data"}>
              {show === "data" ? "Hide data" : `Data (${a.rows.length}${a.truncated ? "+" : ""} rows)`}
            </button>
          )}
          <button type="button" className={btnSecondary} onClick={() => toggle("steps")} aria-expanded={show === "steps"}>
            How it was answered
          </button>
        </div>
        {show === "sql" && a.sql && (
          <div className="mt-3" data-testid="sql">
            {editing ? (
              <textarea className={`${input} min-h-40 font-mono text-xs`} value={sql} onChange={(e) => setSql(e.target.value)} aria-label="SQL" spellCheck={false} />
            ) : (
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">{a.sql}</pre>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={btnSecondary}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(editing ? sql : a.sql!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                {copied ? "Copied" : "Copy SQL"}
              </button>
              {editing ? (
                <button type="button" className={btnSecondary} disabled={busy} onClick={() => onRunSql(sql)}>
                  Run my SQL
                </button>
              ) : (
                <button type="button" className={btnSecondary} onClick={() => setEditing(true)}>
                  Edit and run
                </button>
              )}
              <span className="self-center text-xs text-slate-500">Read-only: edited SQL goes through the same guard.</span>
            </div>
          </div>
        )}
        {show === "data" && (
          <div className="mt-3" data-testid="data-table">
            <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr>
                    {a.columns.map((c) => (
                      <th key={c} className="px-3 py-2 font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {a.rows.slice(0, 100).map((r, i) => (
                    <tr key={i}>
                      {r.map((v, j) => (
                        <td key={j} className="px-3 py-1.5 tabular-nums text-slate-700">
                          {typeof v === "number" ? (Number.isInteger(v) ? v : Math.round(v * 10000) / 10000) : (v ?? "–")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              className={`${btnSecondary} mt-2`}
              onClick={() => {
                const el = document.createElement("a");
                el.href = URL.createObjectURL(new Blob([csv(a.columns, a.rows)], { type: "text/csv;charset=utf-8" }));
                el.download = "datapilot-result.csv";
                el.click();
                URL.revokeObjectURL(el.href);
              }}
            >
              Download CSV
            </button>
          </div>
        )}
        {show === "steps" && (
          <ol className="mt-3 space-y-2" data-testid="steps">
            {a.steps.map((s, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <span aria-hidden="true">{ICON[s.agent]}</span>
                <div>
                  <span className="font-semibold text-slate-800">{s.label}</span> {s.mode === "ai" && <Badge tone="blue">AI</Badge>}
                  <p className="text-slate-600">{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </li>
  );
}
