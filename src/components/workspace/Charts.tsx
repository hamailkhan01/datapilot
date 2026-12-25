import { fmt } from "@/lib/agents/analyst";
import type { Chart } from "@/lib/types";

type Row = (string | number | null)[];

export function ResultChart({ chart, rows, columns }: { chart: Chart; rows: Row[]; columns: string[] }) {
  if (!rows.length) return null;
  if (chart.type === "number") {
    return (
      <div className="rounded-xl bg-indigo-50 px-5 py-4" data-testid="chart-number">
        <div className="text-4xl font-bold tabular-nums text-indigo-900">{fmt(rows[0][0], chart.format)}</div>
        <div className="mt-1 text-xs text-indigo-700">{chart.y === "value" ? "" : chart.y}</div>
      </div>
    );
  }
  if (chart.type === "bar") return <Bars rows={rows} chart={chart} />;
  if (chart.type === "line") return <Line rows={rows} chart={chart} />;
  void columns;
  return null;
}

function Bars({ rows, chart }: { rows: Row[]; chart: Chart }) {
  const data = rows.slice(0, 15).map((r) => ({ label: String(r[0] ?? "(blank)"), v: Number(r[1]) || 0 }));
  const max = Math.max(...data.map((d) => d.v), 0) || 1;
  return (
    <div className="space-y-1.5" role="img" aria-label={`Bar chart of ${chart.y ?? "value"} by ${chart.x ?? "category"}`} data-testid="chart-bar">
      {data.map((d, i) => (
        <div key={`${d.label}-${i}`} className="grid grid-cols-[minmax(90px,30%)_1fr_auto] items-center gap-2 text-sm">
          <span className="truncate text-slate-700" title={d.label}>
            {d.label}
          </span>
          <span className="h-5 rounded bg-slate-100">
            <span className={`block h-5 rounded ${i === 0 ? "bg-indigo-600" : "bg-indigo-300"}`} style={{ width: `${Math.max(1.5, (d.v / max) * 100)}%` }} />
          </span>
          <span className="w-20 text-right tabular-nums text-slate-800">{fmt(d.v, chart.format)}</span>
        </div>
      ))}
      {rows.length > 15 && <p className="text-xs text-slate-500">Showing 15 of {rows.length}. See all rows in the data table.</p>}
    </div>
  );
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const tick = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${MON[Number(v.slice(5, 7)) - 1]} ${Number(v.slice(8))}` : /^\d{4}-\d{2}$/.test(v) ? `${MON[Number(v.slice(5)) - 1]} ${v.slice(2, 4)}` : v);

function Line({ rows, chart }: { rows: Row[]; chart: Chart }) {
  const W = 640;
  const H = 200;
  const P = { l: 56, r: 12, t: 12, b: 26 };
  const vals = rows.map((r) => Number(r[1]) || 0);
  const max = Math.max(...vals, 0) * 1.1 || 1;
  const x = (i: number) => P.l + (i / Math.max(1, rows.length - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  const solid = chart.partial ? vals.slice(0, -1) : vals;
  const path = solid.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const n = vals.length - 1;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(rows.length / 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Line chart of ${chart.y ?? "value"} per ${chart.x ?? "period"}`} data-testid="chart-line">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#e2e8f0" />
          <text x={P.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#64748b">
            {fmt(t, chart.format)}
          </text>
        </g>
      ))}
      <path d={`${path} L${x(solid.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="#4338ca" opacity="0.08" />
      <path d={path} fill="none" stroke="#4338ca" strokeWidth="2" />
      {chart.partial && n > 0 && (
        <g data-testid="partial-point">
          <line x1={x(n - 1)} y1={y(vals[n - 1])} x2={x(n)} y2={y(vals[n])} stroke="#4338ca" strokeWidth="2" strokeDasharray="4 4" opacity="0.6" />
          <text x={x(n) - 4} y={y(vals[n]) - 8} textAnchor="end" fontSize="10" fill="#64748b">
            so far
          </text>
        </g>
      )}
      {vals.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r="2.5" fill={chart.partial && i === n ? "#fff" : "#4338ca"} stroke="#4338ca">
          <title>{`${rows[i][0]}: ${fmt(v, chart.format)}`}</title>
        </circle>
      ))}
      {rows.map((r, i) =>
        (i % every === 0 && rows.length - 1 - i >= every / 2) || i === rows.length - 1 ? (
          <text key={`t${i}`} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle"} fontSize="10" fill="#64748b">
            {tick(String(r[0]))}
          </text>
        ) : null,
      )}
    </svg>
  );
}
