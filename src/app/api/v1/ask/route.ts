import { ask } from "@/lib/agents/orchestrator";
import { api, preflight, readJson } from "@/lib/api";
import { loadSource } from "@/lib/load";
import { AskSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Answers a plain-English question about a sample database or an uploaded CSV. */
export const POST = api(
  async (req) => {
    const body = AskSchema.parse(await readJson(req, 2_200_000));
    return ask({ question: body.question, previous: body.previous ?? null, previousSql: body.previousSql ?? null }, await loadSource(body));
  },
  { limit: 40, bucket: "ask" },
);
export const OPTIONS = preflight;
