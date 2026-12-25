import { aiMode } from "@/lib/agents/ai";
import { api, preflight } from "@/lib/api";

export const dynamic = "force-dynamic";
export const GET = api(async () => ({ status: "ok", ai: aiMode(process.env) }));
export const OPTIONS = preflight;
