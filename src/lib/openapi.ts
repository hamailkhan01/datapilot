export function openapi(serverUrl: string) {
  const err = { $ref: "#/components/schemas/Error" };
  const source = {
    dataset: { type: "string", enum: ["restaurant", "factory", "hospital"] },
    csv: { type: "string", description: "Your own data as CSV text (up to 2 MB, 50,000 rows)" },
    csvName: { type: "string" },
  };
  const answer = { description: "Answer text, chart type, the exact SQL, result rows and the agent trace" };
  const errors = { "400": { description: "Invalid body, unknown question, or SQL rejected by the guard", content: { "application/json": { schema: err } } }, "429": { description: "Rate limited", content: { "application/json": { schema: err } } } };
  return {
    openapi: "3.1.0",
    info: { title: "DataPilot API", version: "1.0.0", description: "Ask questions about business data in plain English. A semantic layer maps the question to defined measures, the SQL is checked by a read-only guard and run on a throwaway copy, and the answer is written from the result rows only. Rate-limited per IP." },
    servers: [{ url: serverUrl }],
    paths: {
      "/api/v1/ask": {
        post: {
          summary: "Ask a question",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["question"], properties: { ...source, question: { type: "string" }, previous: { type: "object", description: "The intent from the previous answer, for follow-ups like 'what about last month?'" }, previousSql: { type: "string" } } }, example: { dataset: "factory", question: "Which machine had the most downtime last month?" } } } },
          responses: { "200": answer, ...errors },
        },
      },
      "/api/v1/sql": { post: { summary: "Run your own read-only SQL", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["sql"], properties: { ...source, sql: { type: "string" } } }, example: { dataset: "hospital", sql: "SELECT visit_type, COUNT(*) FROM appointments GROUP BY 1" } } } }, responses: { "200": answer, ...errors } } },
      "/api/v1/inspect": { post: { summary: "Inspect a CSV: columns, detected measures and groupings, starter questions", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["csv"], properties: { csv: source.csv, csvName: source.csvName } } } } }, responses: { "200": { description: "Dataset info" }, ...errors } } },
      "/api/v1/datasets": { get: { summary: "List sample databases with tables, measures and suggestions", responses: { "200": { description: "Datasets" } } } },
      "/api/v1/datasets/{id}": { get: { summary: "One sample database", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Dataset" } } } },
      "/api/v1/health": { get: { summary: "Status", responses: { "200": { description: "Status" } } } },
    },
    components: { schemas: { Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, requestId: { type: "string" }, details: {} } } } } } },
  };
}
