import { z } from "zod";

const Source = { dataset: z.string().max(40).optional(), csv: z.string().max(2_000_000).optional(), csvName: z.string().trim().max(80).optional(), asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() };
const IntentSchema = z.object({
  metric: z.string().max(80),
  dimension: z.string().max(80).nullable(),
  grain: z.enum(["day", "week", "month", "weekday", "hour"]).nullable(),
  range: z.object({ from: z.string().max(10), to: z.string().max(10), label: z.string().max(80) }).nullable(),
  filters: z.array(z.object({ dimension: z.string().max(80), value: z.string().max(200) })).max(10),
  order: z.enum(["asc", "desc"]),
  limit: z.number().int().min(1).max(50).nullable(),
});
const oneSource = (b: { dataset?: string; csv?: string }) => Boolean(b.dataset) !== Boolean(b.csv);

export const AskSchema = z
  .object({ ...Source, question: z.string().trim().min(2).max(500), previous: IntentSchema.nullable().optional(), previousSql: z.string().max(5000).nullable().optional() })
  .refine(oneSource, { message: "Send either a dataset id or csv text", path: ["dataset"] });

export const SqlSchema = z.object({ ...Source, sql: z.string().min(1).max(5000) }).refine(oneSource, { message: "Send either a dataset id or csv text", path: ["dataset"] });
