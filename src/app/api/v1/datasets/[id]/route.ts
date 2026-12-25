import { api, preflight } from "@/lib/api";
import { loadSample } from "@/lib/db/datasets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api(async (req) => (await loadSample(new URL(req.url).pathname.split("/").pop() ?? "")).info);
export const OPTIONS = preflight;
