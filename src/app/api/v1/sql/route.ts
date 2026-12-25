import { runCustom } from "@/lib/agents/orchestrator";
import { api, preflight, readJson } from "@/lib/api";
import { loadSource } from "@/lib/load";
import { SqlSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Runs edited SQL through the same read-only guard. */
export const POST = api(
  async (req) => {
    const body = SqlSchema.parse(await readJson(req, 2_200_000));
    return runCustom(body.sql, await loadSource(body));
  },
  { limit: 40, bucket: "sql" },
);
export const OPTIONS = preflight;
