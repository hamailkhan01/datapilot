import { z } from "zod";
import { api, preflight, readJson } from "@/lib/api";
import { loadCsv } from "@/lib/db/datasets";

export const runtime = "nodejs";
export const maxDuration = 30;

const Body = z.object({ csv: z.string().min(1).max(2_000_000), csvName: z.string().trim().max(80).optional() });

/** Reads an uploaded CSV and returns its columns, detected measures and groupings, and starter questions. Nothing is stored. */
export const POST = api(
  async (req) => {
    const b = Body.parse(await readJson(req, 2_200_000));
    return (await loadCsv(b.csv, b.csvName || "Uploaded data")).info;
  },
  { limit: 20, bucket: "inspect" },
);
export const OPTIONS = preflight;
