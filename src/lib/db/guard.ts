/**
 * The SQL guard: only one read-only SELECT over the dataset's own tables, with no cartesian joins and
 * a row cap. Every query passes through here, whether the rule-based writer, an AI model or a person
 * wrote it. Queries also run on a throwaway copy of the database, so even a missed write changes nothing.
 */
export class SqlGuardError extends Error {}

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|attach|detach|pragma|vacuum|replace|reindex|analyze|begin|commit|rollback|savepoint|release|load_extension|readfile|writefile|fts3_tokenizer)\b/i;
export const MAX_ROWS = 500;
const ALIAS = String.raw`(?:\s+(?:as\s+)?(?!on\b|using\b|where\b|group\b|order\b|limit\b|join\b|left\b|inner\b|natural\b)[a-z_]\w*)?`;

/** Removes comments and the contents of string literals, so keywords inside them don't count. */
export function strip(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
}

export function guardSql(sql: string, allowedTables: string[]): string {
  const raw = sql.trim().replace(/;\s*$/, "");
  if (!raw) throw new SqlGuardError("The query is empty.");
  if (raw.length > 5000) throw new SqlGuardError("The query is too long.");
  const s = strip(raw);
  if (s.includes(";")) throw new SqlGuardError("Only one statement is allowed.");
  if (!/^\s*(select|with)\b/i.test(s)) throw new SqlGuardError("Only SELECT queries are allowed: this is a read-only connection.");
  const bad = s.match(FORBIDDEN);
  if (bad) throw new SqlGuardError(`"${bad[1].toUpperCase()}" isn't allowed: queries are read-only.`);
  if (/\bwith\s+recursive\b/i.test(s)) throw new SqlGuardError("Recursive queries aren't allowed.");
  if (/\bsqlite_\w+/i.test(s)) throw new SqlGuardError("System tables can't be queried.");
  const allowed = new Set(allowedTables.map((t) => t.toLowerCase()));
  const ctes = new Set([...s.matchAll(/(?:\bwith|,)\s*([a-z_]\w*)\s+as\s*\(/gi)].map((m) => m[1].toLowerCase()));
  for (const m of s.matchAll(/\b(?:from|join)\s+([a-z_]\w*)/gi)) {
    const t = m[1].toLowerCase();
    if (!allowed.has(t) && !ctes.has(t)) throw new SqlGuardError(`Unknown table "${m[1]}". Available: ${allowedTables.join(", ")}.`);
  }
  // Comma joins ("FROM a, b") and joins without a condition can multiply millions of rows.
  if (new RegExp(String.raw`\bfrom\s+[a-z_]\w*${ALIAS}\s*,\s*[a-z_]`, "i").test(s)) throw new SqlGuardError("Use JOIN … ON instead of comma joins.");
  for (const m of s.matchAll(new RegExp(String.raw`\bjoin\s+[a-z_]\w*${ALIAS}(\s*)`, "gi"))) {
    const after = s.slice((m.index ?? 0) + m[0].length);
    if (!/^(on|using)\b/i.test(after)) throw new SqlGuardError("Every JOIN needs an ON condition.");
  }
  if (/\b(cross|natural)\s+join\b/i.test(s)) throw new SqlGuardError("CROSS and NATURAL joins aren't allowed.");
  if ((s.match(/\bjoin\b/gi) ?? []).length > 4) throw new SqlGuardError("At most 4 joins per query.");
  return `SELECT * FROM (${raw}) LIMIT ${MAX_ROWS + 1}`;
}
