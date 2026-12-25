import { api, preflight } from "@/lib/api";
import { loadSample } from "@/lib/db/datasets";
import { SAMPLES } from "@/lib/db/samples";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The sample databases with their tables, measures, groupings and suggested questions. */
export const GET = api(async () => Promise.all(SAMPLES.map(async (s) => (await loadSample(s.id)).info)));
export const OPTIONS = preflight;
