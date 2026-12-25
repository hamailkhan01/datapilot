import { beforeEach, describe, expect, it } from "vitest";
import { POST as askRoute } from "@/app/api/v1/ask/route";
import { GET as datasetsRoute } from "@/app/api/v1/datasets/route";
import { GET as healthRoute } from "@/app/api/v1/health/route";
import { POST as inspectRoute } from "@/app/api/v1/inspect/route";
import { GET as openapiRoute } from "@/app/api/v1/openapi.json/route";
import { POST as sqlRoute } from "@/app/api/v1/sql/route";
import { resetRateLimits } from "@/lib/api";

const post = (url: string, body: unknown, ip = "1.1.1.1") => new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
const json = async (r: Response) => (await r.json()) as { data?: Record<string, unknown> & { rows?: unknown[] }; error?: { code: string; message: string } };

beforeEach(() => resetRateLimits());

describe("API", () => {
  it("answers a question", async () => {
    const r = await askRoute(post("/api/v1/ask", { dataset: "factory", question: "Scrap rate by shift" }));
    expect(r.status).toBe(200);
    expect(r.headers.get("x-request-id")).toBeTruthy();
    const j = await json(r);
    expect(j.data?.status).toBe("answered");
    expect(String(j.data?.sql)).toMatch(/^SELECT/);
  });
  it("validates input", async () => {
    expect((await askRoute(post("/api/v1/ask", { question: "Scrap rate" }))).status).toBe(400);
    expect((await askRoute(post("/api/v1/ask", { dataset: "factory", csv: "a,b\n1,2", question: "rows" }))).status).toBe(400);
    expect((await json(await askRoute(post("/api/v1/ask", { dataset: "nope", question: "Scrap rate" })))).error?.code).toBe("invalid_dataset");
    const notJson = new Request("http://localhost/api/v1/ask", { method: "POST", headers: { "content-type": "text/plain" }, body: "hi" });
    expect((await askRoute(notJson)).status).toBe(415);
  });
  it("rejects unsafe SQL with a clear code", async () => {
    const r = await sqlRoute(post("/api/v1/sql", { dataset: "hospital", sql: "DROP TABLE appointments" }));
    expect(r.status).toBe(400);
    expect((await json(r)).error?.code).toBe("sql_rejected");
    const e = await json(await sqlRoute(post("/api/v1/sql", { dataset: "hospital", sql: "SELECT nope FROM appointments" })));
    expect(e.error?.code).toBe("sql_error");
  });
  it("runs custom SQL", async () => {
    const j = await json(await sqlRoute(post("/api/v1/sql", { dataset: "hospital", sql: "SELECT status, COUNT(*) AS n FROM appointments GROUP BY 1" })));
    expect(j.data?.rows?.length).toBeGreaterThan(1);
  });
  it("inspects and answers about a CSV", async () => {
    const csv = "day,team,hours\n2026-12-01,A,5\n2026-12-01,B,7\n2026-12-02,A,4";
    const info = await json(await inspectRoute(post("/api/v1/inspect", { csv, csvName: "timesheet.csv" })));
    expect(info.data?.name).toBe("timesheet.csv");
    const a = await json(await askRoute(post("/api/v1/ask", { csv, question: "total hours by team" })));
    expect(a.data?.rows).toEqual([["A", 9], ["B", 7]]);
    expect((await json(await inspectRoute(post("/api/v1/inspect", { csv: "only,a,header" })))).error?.code).toBe("invalid_dataset");
  });
  it("rate-limits per IP", async () => {
    let last = 0;
    for (let i = 0; i < 41; i++) last = (await askRoute(post("/api/v1/ask", { dataset: "restaurant", question: "Revenue by channel" }, "9.9.9.9"))).status;
    expect(last).toBe(429);
    expect((await askRoute(post("/api/v1/ask", { dataset: "restaurant", question: "Revenue by channel" }, "8.8.8.8"))).status).toBe(200);
  });
  it("lists datasets, health and the OpenAPI schema", async () => {
    const d = await json(await datasetsRoute(new Request("http://localhost/api/v1/datasets")));
    expect((d.data as unknown as { id: string }[]).map((x) => x.id)).toEqual(["restaurant", "factory", "hospital"]);
    expect((await json(await healthRoute(new Request("http://localhost/api/v1/health")))).data).toEqual({ status: "ok", ai: "rules" });
    const o = (await openapiRoute(new Request("http://localhost/api/v1/openapi.json")).json()) as { openapi: string; paths: Record<string, unknown> };
    expect(o.openapi).toBe("3.1.0");
    expect(Object.keys(o.paths)).toEqual(expect.arrayContaining(["/api/v1/ask", "/api/v1/sql", "/api/v1/inspect"]));
  });
});
