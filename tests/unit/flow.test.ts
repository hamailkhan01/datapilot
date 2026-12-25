import { describe, expect, it } from "vitest";
import { ask, runCustom } from "@/lib/agents/orchestrator";
import { loadCsv, loadSample } from "@/lib/db/datasets";
import { SqlGuardError } from "@/lib/db/guard";

const AS_OF = "2026-12-25";
const RULES = { env: {} };
const q = async (dataset: string, question: string, asOf = AS_OF) => ask({ question, previous: null, previousSql: null }, await loadSample(dataset, asOf), RULES);

describe("every suggested question is answered", () => {
  for (const id of ["restaurant", "factory", "hospital"]) {
    it(id, async () => {
      const d = await loadSample(id, AS_OF);
      for (const s of d.info.suggestions) {
        const a = await ask({ question: s, previous: null, previousSql: null }, d, RULES);
        expect(a.status, s).toBe("answered");
        expect(a.rows.length, s).toBeGreaterThan(0);
        expect(a.sql, s).toMatch(/^SELECT|^WITH/i);
        expect(a.steps.map((x) => x.agent)).toEqual(["schema", "interpreter", "sql-writer", "guard", "runner", "analyst"]);
      }
    });
  }
});

describe("the planted patterns show up whatever today's date is", () => {
  for (const asOf of ["2026-12-25", "2027-03-14", "2027-07-02"]) {
    it(asOf, async () => {
      expect((await q("restaurant", "Which dish made the most revenue?", asOf)).rows[0][0]).toBe("Butter Chicken");
      expect((await q("restaurant", "Average order value by server", asOf)).rows[0][0]).toBe("Marco");
      expect((await q("factory", "Which machine had the most downtime?", asOf)).rows[0][0]).toBe("Press 4");
      expect((await q("factory", "Scrap rate by shift", asOf)).rows[0][0]).toBe("Night");
      expect((await q("hospital", "Which department has the highest no-show rate?", asOf)).rows[0][0]).toBe("Dermatology");
      expect((await q("hospital", "Readmission rate by age group", asOf)).rows[0][0]).toBe("75+");
    });
  }
});

describe("answers", () => {
  it("are written from the rows and name the leader", async () => {
    const a = await q("factory", "Which machine had the most downtime last month?");
    expect(a.chart).toMatchObject({ type: "bar", format: "hours" });
    expect(a.text).toContain("Press 4");
    expect(a.text).toContain("November");
  });
  it("show a trend as a line and leave out the unfinished period", async () => {
    const a = await q("factory", "units produced per week");
    expect(a.chart.type).toBe("line");
    expect(a.text).toMatch(/isn't over yet/);
  });
  it("single numbers come back as a number card", async () => {
    const a = await q("hospital", "How many telehealth appointments last month?");
    expect(a.chart.type).toBe("number");
    expect(a.rows).toHaveLength(1);
  });
  it("support follow-ups that swap the period or add a filter", async () => {
    const d = await loadSample("restaurant", AS_OF);
    const first = await ask({ question: "Revenue by channel last month", previous: null, previousSql: null }, d, RULES);
    const second = await ask({ question: "and this month?", previous: first.intent, previousSql: first.sql }, d, RULES);
    expect(second.status).toBe("answered");
    expect(second.intent).toMatchObject({ metric: "revenue", dimension: "channel" });
    expect(second.intent?.range?.from).toBe("2026-12-01");
    const third = await ask({ question: "what about delivery only?", previous: second.intent, previousSql: second.sql }, d, RULES);
    expect(third.intent?.filters).toEqual([{ dimension: "channel", value: "delivery" }]);
  });
  it("don't turn a request for individual records into a total", async () => {
    const a = await q("hospital", "list the five longest stays with their dates");
    expect(a.status).toBe("clarify");
    expect(a.text).toMatch(/Edit and run/);
  });
  it("ask for clarification when the question is out of scope", async () => {
    const a = await q("hospital", "what's the weather like?");
    expect(a.status).toBe("clarify");
    expect(a.sql).toBeNull();
    expect(a.suggestions.length).toBeGreaterThan(0);
  });
});

describe("custom SQL", () => {
  it("runs read-only queries", async () => {
    const a = runCustom("SELECT visit_type, COUNT(*) AS n FROM appointments GROUP BY 1 ORDER BY 2 DESC", await loadSample("hospital", AS_OF));
    expect(a.columns).toEqual(["visit_type", "n"]);
    expect(a.chart.type).toBe("bar");
  });
  it("rejects writes, and the data is unchanged afterwards", async () => {
    const d = await loadSample("hospital", AS_OF);
    const before = runCustom("SELECT COUNT(*) FROM appointments", d).rows[0][0];
    expect(() => runCustom("DELETE FROM appointments", d)).toThrow(SqlGuardError);
    expect(runCustom("SELECT COUNT(*) FROM appointments", d).rows[0][0]).toBe(before);
  });
  it("marks results over the row cap as truncated", async () => {
    const a = runCustom("SELECT * FROM order_items", await loadSample("restaurant", AS_OF));
    expect(a.rows).toHaveLength(500);
    expect(a.truncated).toBe(true);
  });
});

describe("CSV upload", () => {
  const csv = ["date,region,product,units,revenue", "2026-11-03,North,Widget,12,240", "2026-11-04,South,Widget,8,160", "2026-11-04,North,Gadget,5,300", "2026-12-01,South,Gadget,7,420", "2026-12-02,North,Widget,3,60"].join("\n");
  it("detects measures, groupings and dates and suggests questions", async () => {
    const d = await loadCsv(csv, "sales.csv");
    expect(d.info.metrics.map((m) => m.id)).toEqual(expect.arrayContaining(["rows", "sum_units", "sum_revenue"]));
    expect(d.info.dimensions.map((x) => x.id)).toEqual(["region", "product"]);
    expect(d.info.asOf).toBe("2026-12-03");
    for (const s of d.info.suggestions) expect((await ask({ question: s, previous: null, previousSql: null }, d, RULES)).status, s).toBe("answered");
  });
  it("answers questions about it", async () => {
    const d = await loadCsv(csv, "sales.csv");
    const a = await ask({ question: "total revenue by region", previous: null, previousSql: null }, d, RULES);
    expect(a.rows).toEqual([["North", 600], ["South", 580]]);
    const f = await ask({ question: "revenue for Widget", previous: null, previousSql: null }, d, RULES);
    expect(f.rows[0][0]).toBe(460);
  });
  it("rejects empty or broken files", async () => {
    await expect(loadCsv("just a header")).rejects.toThrow(/header row/);
  });
});

describe("AI mode", () => {
  const env = { ANTHROPIC_API_KEY: "test" };
  const reply = (obj: unknown) => new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(obj) }] }), { status: 200 });

  it("uses AI answer text only when its numbers are in the result", async () => {
    const d = await loadSample("factory", AS_OF);
    const good = await ask({ question: "Which machine had the most downtime last month?", previous: null, previousSql: null }, d, { env, fetch: (async () => reply({ answer: "Press 4 had the most downtime." })) as typeof fetch });
    expect(good.mode).toBe("ai");
    expect(good.text).toBe("Press 4 had the most downtime.");
    const bad = await ask({ question: "Which machine had the most downtime last month?", previous: null, previousSql: null }, d, { env, fetch: (async () => reply({ answer: "Press 4 had 999 hours of downtime." })) as typeof fetch });
    expect(bad.mode).toBe("rules");
    expect(bad.text).not.toContain("999");
  });
  it("lets the AI write SQL for questions the rules can't map, through the guard", async () => {
    const d = await loadSample("hospital", AS_OF);
    const calls: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { system: string };
      calls.push(body.system.slice(0, 20));
      return /SELECT query/.test(body.system) ? reply({ sql: "SELECT d.name AS department, COUNT(*) AS n FROM appointments a JOIN departments d ON d.id = a.department_id GROUP BY 1 ORDER BY 2 DESC" }) : reply({ answer: "Here is the breakdown." });
    }) as typeof fetch;
    const a = await ask({ question: "how do the doctors compare?", previous: null, previousSql: null }, d, { env, fetch: f });
    expect(a.status).toBe("answered");
    expect(a.steps.some((s) => s.agent === "sql-writer" && s.mode === "ai")).toBe(true);
    expect(a.rows.length).toBeGreaterThan(1);
  });
  it("retries once and then refuses when the AI keeps writing unsafe SQL", async () => {
    const d = await loadSample("hospital", AS_OF);
    let n = 0;
    const f = (async () => {
      n++;
      return reply({ sql: "DELETE FROM appointments WHERE 1=1" });
    }) as typeof fetch;
    const a = await ask({ question: "how do the doctors compare?", previous: null, previousSql: null }, d, { env, fetch: f });
    expect(n).toBe(2);
    expect(a.status).toBe("clarify");
    expect(a.sql).toBeNull();
    expect(runCustom("SELECT COUNT(*) FROM appointments", d).rows[0][0]).toBeGreaterThan(1000);
  });
  it("falls back to the rules when the AI is down", async () => {
    const d = await loadSample("restaurant", AS_OF);
    const a = await ask({ question: "Revenue by channel", previous: null, previousSql: null }, d, { env, fetch: (async () => new Response("down", { status: 500 })) as typeof fetch });
    expect(a.status).toBe("answered");
    expect(a.mode).toBe("rules");
  });
});
