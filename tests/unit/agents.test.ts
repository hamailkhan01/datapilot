import { describe, expect, it } from "vitest";
import { fmt, grounded } from "@/lib/agents/analyst";
import { interpret, parseGrain, parseRange } from "@/lib/agents/interpreter";
import { buildSql, IntentError } from "@/lib/agents/sqlwriter";
import { loadSample } from "@/lib/db/datasets";

const AS_OF = "2026-12-25";

describe("date ranges", () => {
  it("understands common periods (end dates are exclusive)", () => {
    expect(parseRange(" last month ", AS_OF).range).toMatchObject({ from: "2026-11-01", to: "2026-12-01" });
    expect(parseRange(" this month ", AS_OF).range).toMatchObject({ from: "2026-12-01", to: "2026-12-26" });
    expect(parseRange(" yesterday ", AS_OF).range).toMatchObject({ from: "2026-12-24", to: "2026-12-25" });
    expect(parseRange(" last 7 days ", AS_OF).range).toMatchObject({ from: "2026-12-18", to: "2026-12-25" });
    expect(parseRange(" last week ", AS_OF).range).toMatchObject({ from: "2026-12-14", to: "2026-12-21" });
    expect(parseRange(" in october ", AS_OF).range).toMatchObject({ from: "2026-10-01", to: "2026-11-01" });
    expect(parseRange(" all time ", AS_OF).all).toBe(true);
    expect(parseRange(" top dishes ", AS_OF).range).toBeNull();
  });
  it("understands time grains", () => {
    expect(parseGrain(" revenue per week ")).toBe("week");
    expect(parseGrain(" by month ")).toBe("month");
    expect(parseGrain(" by day of week ")).toBe("weekday");
    expect(parseGrain(" top dish ")).toBeNull();
  });
});

describe("interpreter and SQL writer", () => {
  it("maps a restaurant question onto the semantic layer", async () => {
    const d = await loadSample("restaurant", AS_OF);
    const r = interpret("Which dish made the most money last month?", d.semantic, AS_OF);
    expect(r.intent).toMatchObject({ metric: "revenue", dimension: "dish", order: "desc" });
    expect(r.intent?.range?.from).toBe("2026-11-01");
    const sql = buildSql(r.intent!, d.semantic);
    expect(sql.shape).toBe("group");
    expect(sql.params).toContain("2026-11-01");
  });
  it("turns known values into filters and passes them as parameters", async () => {
    const d = await loadSample("restaurant", AS_OF);
    const r = interpret("revenue from delivery orders last month", d.semantic, AS_OF);
    expect(r.intent?.filters).toEqual([{ dimension: "channel", value: "delivery" }]);
    const sql = buildSql(r.intent!, d.semantic);
    expect(sql.sql).not.toContain("'delivery'");
    expect(sql.params).toContain("delivery");
  });
  it("keeps context for follow-ups", async () => {
    const d = await loadSample("factory", AS_OF);
    const first = interpret("downtime by machine last month", d.semantic, AS_OF);
    const next = interpret("what about this month?", d.semantic, AS_OF, first.intent);
    expect(next.followUp).toBe(true);
    expect(next.intent).toMatchObject({ metric: "downtime", dimension: "machine" });
    expect(next.intent?.range?.from).toBe("2026-12-01");
  });
  it("asks for clarification instead of guessing", async () => {
    const d = await loadSample("hospital", AS_OF);
    const r = interpret("tell me something interesting", d.semantic, AS_OF);
    expect(r.intent).toBeNull();
    expect(r.clarify).toBeTruthy();
  });
  it("refuses splits that would double count", async () => {
    const d = await loadSample("restaurant", AS_OF);
    const r = interpret("guests by dish", d.semantic, AS_OF);
    expect(r.intent).toMatchObject({ metric: "covers", dimension: "dish" });
    expect(() => buildSql(r.intent!, d.semantic)).toThrow(IntentError);
    // Counting distinct orders per dish is safe.
    expect(() => buildSql(interpret("orders by dish", d.semantic, AS_OF).intent!, d.semantic)).not.toThrow();
  });
});

describe("analyst helpers", () => {
  it("formats numbers for people", () => {
    expect(fmt(1234.5, "money")).toBe("$1,235");
    expect(fmt(18.5, "money")).toBe("$18.50");
    expect(fmt(0.084, "percent")).toBe("8.4%");
    expect(fmt(0.0496, "percent")).toBe("5.0%");
    expect(fmt(0.296, "percent")).toBe("29.6%");
    expect(fmt(12345, "count")).toBe("12,345");
  });
  it("only accepts AI text whose numbers are in the result", () => {
    const rows = [["Press 4", 42.82], ["Press 2", 10.67]];
    expect(grounded("Press 4 had the most downtime: 42.8 hours, four times Press 2 (10.7).", rows)).toBe(true);
    expect(grounded("Press 4 had 55 hours of downtime.", rows)).toBe(false);
  });
});
