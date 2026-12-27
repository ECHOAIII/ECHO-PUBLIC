const MAX_SQL_LENGTH = 20000;
const MAX_ROWS = 100;
const MAX_PARAMS = 100;
const DESTRUCTIVE_CONFIRMATION = "ECHO_CONFIRM_DESTRUCTIVE";

const TARGETS = new Map([
  ["primary", "DB_MAIN"],
  ...Array.from({ length: 9 }, (_, i) => [
    `shard-${String(i + 1).padStart(2, "0")}`,
    `DB_SHARD_${String(i + 1).padStart(2, "0")}`
  ])
]);

function fail(message) {
  const error = new Error(message);
  error.status = 400;
  throw error;
}

function cleanSql(sql) {
  if (typeof sql !== "string") fail("sql must be a string");
  const value = sql.trim();
  if (!value || value.length > MAX_SQL_LENGTH) fail("SQL is empty or exceeds the limit");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail("SQL contains control characters");
  if (/--|\/\*|\*\//.test(value)) fail("SQL comments are not accepted by the admin API");
  const withoutTrailing = value.replace(/;+\s*$/, "");
  if (withoutTrailing.includes(";")) fail("Only one SQL statement is allowed per request");
  return withoutTrailing;
}

function paramsFor(params) {
  if (params === undefined) return [];
  if (!Array.isArray(params) || params.length > MAX_PARAMS) fail("params must be an array with at most 100 values");
  for (const value of params) {
    if (value !== null && !["string", "number", "boolean"].includes(typeof value)) {
      fail("Only string, number, boolean, and null SQL parameters are accepted");
    }
    if (typeof value === "string" && value.length > 10000) fail("A SQL parameter is too large");
    if (typeof value === "number" && !Number.isFinite(value)) fail("SQL numeric parameters must be finite");
  }
  return params;
}

export function resolveDatabase(env, target) {
  const binding = TARGETS.get(target);
  if (!binding) fail("Unknown database target");
  const db = env[binding];
  if (!db || typeof db.prepare !== "function") {
    const error = new Error("The requested D1 binding is not configured");
    error.status = 503;
    throw error;
  }
  return { db, binding, target };
}

export function configuredDatabaseTargets(env) {
  return [...TARGETS.entries()].filter(([, binding]) =>
    env[binding] && typeof env[binding].prepare === "function"
  ).map(([target, binding]) => ({ target, binding }));
}

export async function inspectDatabase(env, input) {
  const { db, binding, target } = resolveDatabase(env, input.target);
  const objects = await db.prepare(
    "SELECT type, name, tbl_name AS tableName, sql FROM sqlite_master WHERE type IN ('table','view','index','trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name LIMIT 500"
  ).all();
  let table = null;
  if (input.table !== undefined) {
    if (typeof input.table !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(input.table)) {
      fail("Invalid table name");
    }
    const exists = await db.prepare(
      "SELECT name, type, sql FROM sqlite_master WHERE name = ? AND type IN ('table','view') LIMIT 1"
    ).bind(input.table).first();
    if (!exists) fail("Requested table does not exist");
    const columns = await db.prepare(`PRAGMA table_info("${input.table}")`).all();
    const indexes = await db.prepare(`PRAGMA index_list("${input.table}")`).all();
    const foreignKeys = await db.prepare(`PRAGMA foreign_key_list("${input.table}")`).all();
    table = { ...exists, columns: columns.results || [], indexes: indexes.results || [], foreignKeys: foreignKeys.results || [] };
  }
  return {
    target, binding,
    objectCount: objects.results?.length || 0,
    objects: objects.results || [],
    table
  };
}

export async function queryDatabase(env, input) {
  const { db, binding, target } = resolveDatabase(env, input.target);
  const sql = cleanSql(input.sql);
  if (!/^SELECT\b/i.test(sql)) fail("The query endpoint accepts SELECT statements only");
  if (/\b(?:INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|DETACH|VACUUM|PRAGMA)\b/i.test(sql)) {
    fail("The query contains a non-read operation");
  }
  const params = paramsFor(input.params);
  const limited = /\bLIMIT\s+(\d+)/i.exec(sql);
  if (limited && Number(limited[1]) > MAX_ROWS) fail("LIMIT cannot exceed 100 rows");
  const boundedSql = limited ? sql : `${sql} LIMIT ${MAX_ROWS}`;
  const result = await db.prepare(boundedSql).bind(...params).all();
  return {
    target, binding,
    results: (result.results || []).slice(0, MAX_ROWS),
    returnedRows: Math.min(result.results?.length || 0, MAX_ROWS),
    rowLimit: MAX_ROWS,
    meta: result.meta || null
  };
}

export function classifyMutation(sql, confirmation) {
  const value = cleanSql(sql);
  const keyword = value.match(/^([A-Za-z]+)/)?.[1]?.toUpperCase();
  const allowed = new Set(["INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "ALTER", "DROP"]);
  if (!allowed.has(keyword)) fail("This SQL operation is not allowed");
  if (/\b(?:ATTACH|DETACH|VACUUM|PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(value)) {
    fail("Database control statements are not allowed");
  }
  if (keyword === "UPDATE" && !/\bWHERE\b/i.test(value)) fail("UPDATE requires a WHERE clause");
  if (keyword === "DELETE" && !/\bWHERE\b/i.test(value)) fail("DELETE requires a WHERE clause");
  if (keyword === "CREATE" && !/^CREATE\s+(?:TABLE|(?:UNIQUE\s+)?INDEX)\b/i.test(value)) {
    fail("Only CREATE TABLE and CREATE INDEX are supported");
  }
  if (keyword === "ALTER" && !/^ALTER\s+TABLE\s+[A-Za-z_][A-Za-z0-9_]*\s+ADD\s+(?:COLUMN\s+)?[A-Za-z_][A-Za-z0-9_]*\b/i.test(value)) {
    fail("Only additive ALTER TABLE ... ADD COLUMN migrations are supported");
  }
  if (keyword === "DROP" && !/^DROP\s+INDEX\b/i.test(value)) {
    fail("Only DROP INDEX is supported; table and database drops are blocked");
  }
  const destructive = keyword === "DELETE" || keyword === "DROP";
  if (destructive && confirmation !== DESTRUCTIVE_CONFIRMATION) {
    fail("This operation requires explicit destructive confirmation");
  }
  return { sql: value, keyword, destructive };
}

export async function executeDatabase(env, input, requestId = "unknown") {
  const { db, binding, target } = resolveDatabase(env, input.target);
  const operation = classifyMutation(input.sql, input.confirmation);
  const params = paramsFor(input.params);
  const result = await db.prepare(operation.sql).bind(...params).run();
  console.log(JSON.stringify({
    service: "ECHO Evolution",
    event: "database_operation",
    requestId,
    target,
    binding,
    operation: operation.keyword,
    destructive: operation.destructive,
    sqlSha256: await hashText(operation.sql),
    changes: result.meta?.changes ?? null,
    success: Boolean(result.success)
  }));
  return { target, operation: operation.keyword, success: Boolean(result.success), meta: result.meta || null };
}

export async function applyDatabaseMigration(env, input, requestId = "unknown") {
  const { db, binding, target } = resolveDatabase(env, input.target);
  if (typeof input.migrationId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,99}$/.test(input.migrationId)) {
    fail("migrationId must be 3-100 safe characters");
  }
  if (!Array.isArray(input.statements) || input.statements.length < 1 || input.statements.length > 20) {
    fail("A migration must contain between 1 and 20 statements");
  }
  const prepared = input.statements.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) fail("Each migration statement must be an object");
    const operation = classifyMutation(item.sql, input.confirmation);
    return { operation, params: paramsFor(item.params) };
  });
  const existing = await db.prepare(
    "SELECT migration_id FROM __echo_evolution_migrations WHERE migration_id = ? LIMIT 1"
  ).bind(input.migrationId).first().catch(() => null);
  if (existing) return { target, binding, migrationId: input.migrationId, alreadyApplied: true, applied: false };

  const statements = [
    db.prepare("CREATE TABLE IF NOT EXISTS __echo_evolution_migrations (migration_id TEXT PRIMARY KEY, applied_at TEXT NOT NULL, request_id TEXT NOT NULL)"),
    ...prepared.map(item => db.prepare(item.operation.sql).bind(...item.params)),
    db.prepare("INSERT INTO __echo_evolution_migrations (migration_id, applied_at, request_id) VALUES (?, ?, ?)")
      .bind(input.migrationId, new Date().toISOString(), requestId)
  ];
  const results = await db.batch(statements);
  console.log(JSON.stringify({
    service: "ECHO Evolution",
    event: "database_migration_applied",
    requestId,
    target,
    binding,
    migrationId: input.migrationId,
    statementCount: prepared.length,
    destructive: prepared.some(item => item.operation.destructive)
  }));
  return { target, binding, migrationId: input.migrationId, applied: true, statementCount: prepared.length, success: results.every(result => result.success !== false) };
}

async function hashText(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export const DATABASE_ADMIN_LIMITS = Object.freeze({
  maxSqlLength: MAX_SQL_LENGTH,
  maxRows: MAX_ROWS,
  maxParams: MAX_PARAMS,
  maxMigrationStatements: 20,
  destructiveConfirmation: DESTRUCTIVE_CONFIRMATION
});
