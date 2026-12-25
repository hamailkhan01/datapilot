export type Format = "money" | "count" | "percent" | "number" | "minutes" | "hours" | "days";
export type Grain = "day" | "week" | "month" | "weekday" | "hour";

export interface Base {
  from: string;
  time: string;
  joins: Record<string, string>;
}

export interface Metric {
  id: string;
  label: string;
  synonyms: string[];
  base: string;
  sql: string;
  joins: string[];
  format: Format;
  higherIsBetter: boolean;
  /** Totals can be split into shares of a whole (revenue yes, an average no). */
  additive: boolean;
  /** "line" metrics need the line-level join; an order-level metric can't be split by a line-level dimension. */
  level: "row" | "line";
}

export interface Dimension {
  id: string;
  label: string;
  synonyms: string[];
  /** SQL and joins per base table it applies to. */
  on: Record<string, { sql: string; joins: string[]; level: "row" | "line" }>;
  values: string[];
}

export interface Semantic {
  bases: Record<string, Base>;
  metrics: Metric[];
  dimensions: Dimension[];
}

export interface ColumnInfo {
  name: string;
  type: string;
  sample: string[];
}

export interface TableInfo {
  name: string;
  description: string;
  rows: number;
  columns: ColumnInfo[];
}

export interface DatasetInfo {
  id: string;
  name: string;
  industry: string;
  description: string;
  asOf: string;
  tables: TableInfo[];
  suggestions: string[];
  metrics: { id: string; label: string }[];
  dimensions: { id: string; label: string }[];
}

export interface Range {
  from: string;
  to: string;
  label: string;
}

export interface Filter {
  dimension: string;
  value: string;
}

export interface Intent {
  metric: string;
  dimension: string | null;
  grain: Grain | null;
  range: Range | null;
  filters: Filter[];
  order: "desc" | "asc";
  limit: number | null;
}

export interface Chart {
  type: "number" | "bar" | "line" | "table";
  x?: string;
  y?: string;
  format?: Format;
  /** The last point is an unfinished period (this week or month so far). */
  partial?: boolean;
}

export interface Step {
  agent: "schema" | "interpreter" | "sql-writer" | "guard" | "runner" | "analyst";
  label: string;
  detail: string;
  mode: "rules" | "ai";
}

export interface Answer {
  question: string;
  status: "answered" | "clarify" | "error";
  text: string;
  intent: Intent | null;
  understood: string[];
  sql: string | null;
  columns: string[];
  rows: (string | number | null)[][];
  chart: Chart;
  steps: Step[];
  mode: "rules" | "ai";
  truncated: boolean;
  suggestions: string[];
}
