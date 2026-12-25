import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, dataset: string) {
  await page.goto(`/app?dataset=${dataset}`);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "1");
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Ask your data");
}
async function ask(page: Page, q: string) {
  const before = await page.getByTestId("turn").count();
  await page.getByRole("textbox", { name: "Question", exact: true }).fill(q);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByTestId("turn")).toHaveCount(before + 1);
  return page.getByTestId("turn").last();
}

test("landing page opens the restaurant sample and a suggestion gets answered", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try it with a sample database" }).click();
  await expect(page.getByRole("heading", { name: /Saffron Table/ })).toBeVisible();
  await page.getByTestId("suggestions").getByRole("button", { name: "Which dishes made the most revenue last month?" }).click();
  const turn = page.getByTestId("turn").last();
  await expect(turn.getByTestId("answer-text")).toContainText("Butter Chicken");
  await expect(turn.getByTestId("chart-bar")).toBeVisible();
});

test("shows the SQL, the data and the agent steps", async ({ page }) => {
  await open(page, "factory");
  const turn = await ask(page, "Which machine had the most downtime last month?");
  await expect(turn.getByTestId("answer-text")).toContainText("Press 4");
  await turn.getByRole("button", { name: "Show SQL" }).click();
  await expect(turn.getByTestId("sql")).toContainText("SELECT");
  await turn.getByRole("button", { name: /Data \(/ }).click();
  await expect(turn.getByTestId("data-table").locator("tbody tr").first()).toContainText("Press 4");
  const download = page.waitForEvent("download");
  await turn.getByRole("button", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toBe("datapilot-result.csv");
  await turn.getByRole("button", { name: "How it was answered" }).click();
  await expect(turn.getByTestId("steps").locator("li")).toHaveCount(6);
});

test("follow-up questions keep the context", async ({ page }) => {
  await open(page, "restaurant");
  await ask(page, "Revenue by channel last month");
  const turn = await ask(page, "what about delivery only?");
  await expect(turn).toHaveAttribute("data-status", "answered");
  await expect(turn).toContainText("Channel = delivery");
  await expect(turn.getByTestId("chart-number")).toBeVisible();
});

test("trends are drawn as a line", async ({ page }) => {
  await open(page, "hospital");
  const turn = await ask(page, "Admissions per week");
  await expect(turn.getByTestId("chart-line")).toBeVisible();
  await expect(turn.getByTestId("answer-text")).toContainText("week");
  await expect(turn.getByTestId("partial-point")).toBeVisible();
});

test("vague questions get a clarifying answer with suggestions", async ({ page }) => {
  await open(page, "hospital");
  const turn = await ask(page, "what's the weather like?");
  await expect(turn).toHaveAttribute("data-status", "clarify");
  await turn.getByRole("button").filter({ hasText: "no-show" }).first().click();
  await expect(page.getByTestId("turn").last()).toHaveAttribute("data-status", "answered");
});

test("edited SQL runs read-only and unsafe SQL is refused", async ({ page }) => {
  await open(page, "hospital");
  const turn = await ask(page, "Appointments by visit type");
  await turn.getByRole("button", { name: "Show SQL" }).click();
  await turn.getByRole("button", { name: "Edit and run" }).click();
  await turn.getByLabel("SQL").fill("DELETE FROM appointments");
  await turn.getByRole("button", { name: "Run my SQL" }).click();
  await expect(page.getByTestId("error")).toContainText("read-only");
  await turn.getByLabel("SQL").fill("SELECT status, COUNT(*) AS n FROM appointments GROUP BY 1 ORDER BY 2 DESC");
  await turn.getByRole("button", { name: "Run my SQL" }).click();
  await expect(page.getByTestId("turn").last()).toContainText("Your own SQL");
});

test("switching datasets and uploading a CSV", async ({ page }) => {
  await open(page, "restaurant");
  await page.locator('[data-dataset="factory"]').click();
  await expect(page.getByRole("heading", { name: /Northfield/ })).toBeVisible();
  const csv = "date,region,product,units,revenue\n2026-11-03,North,Widget,12,240\n2026-11-04,South,Widget,8,160\n2026-11-04,North,Gadget,5,300\n2026-12-01,South,Gadget,7,420\n";
  await page.getByLabel("Upload CSV").setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByRole("heading", { name: "sales.csv" })).toBeVisible();
  const turn = await ask(page, "total revenue by region");
  await expect(turn.getByTestId("answer-text")).toContainText("North");
  await page.getByLabel("Upload CSV").setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from("just one line") });
  await expect(page.getByTestId("error")).toContainText("header row");
});

test("docs page and API schema", async ({ page, request }) => {
  await page.goto("/docs");
  await expect(page.getByRole("heading", { name: "POST /api/v1/ask" })).toBeVisible();
  const r = await request.get("/api/v1/openapi.json");
  expect((await r.json()).openapi).toBe("3.1.0");
});

test("works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "factory");
  const turn = await ask(page, "Scrap rate by shift");
  await expect(turn.getByTestId("answer-text")).toContainText("Night");
  await expect(page.getByTestId("schema")).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});
