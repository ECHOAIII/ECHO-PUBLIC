import test from "node:test";
import assert from "node:assert/strict";
import { classifyMutation, configuredDatabaseTargets, resolveDatabase, DATABASE_ADMIN_LIMITS } from "../src/database-admin.js";

test("maps primary and all nine shards to explicit bindings", () => {
  const env = { DB_MAIN: { prepare() {} }, ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`DB_SHARD_${String(i + 1).padStart(2, "0")}`, { prepare() {} }])
  ) };
  assert.equal(configuredDatabaseTargets(env).length, 10);
  assert.equal(resolveDatabase(env, "primary").binding, "DB_MAIN");
  assert.equal(resolveDatabase(env, "shard-09").binding, "DB_SHARD_09");
});

test("unknown or unconfigured databases fail closed", () => {
  assert.throws(() => resolveDatabase({}, "primary"), /not configured/);
  assert.throws(() => resolveDatabase({}, "shard-10"), /Unknown database/);
});

test("allows safe CRUD and additive schema changes", () => {
  assert.equal(classifyMutation("INSERT INTO notes(value) VALUES (?)").keyword, "INSERT");
  assert.equal(classifyMutation("UPDATE notes SET value = ? WHERE id = ?", "").keyword, "UPDATE");
  assert.equal(classifyMutation("ALTER TABLE notes ADD COLUMN label TEXT").keyword, "ALTER");
  assert.equal(classifyMutation("CREATE INDEX idx_notes_value ON notes(value)").keyword, "CREATE");
});

test("requires WHERE for update and delete", () => {
  assert.throws(() => classifyMutation("UPDATE notes SET value = 1"), /WHERE/);
  assert.throws(() => classifyMutation("DELETE FROM notes"), /WHERE/);
});

test("blocks table drops and arbitrary schema rewrites", () => {
  assert.throws(() => classifyMutation("DROP TABLE notes", "ECHO_CONFIRM_DESTRUCTIVE"), /Only DROP INDEX/);
  assert.throws(() => classifyMutation("ALTER TABLE notes DROP COLUMN value"), /Only additive/);
  assert.throws(() => classifyMutation("VACUUM"), /not allowed/);
});

test("requires explicit confirmation for deletion and index removal", () => {
  assert.throws(() => classifyMutation("DELETE FROM notes WHERE id = ?", ""), /confirmation/);
  assert.equal(classifyMutation("DELETE FROM notes WHERE id = ?", DATABASE_ADMIN_LIMITS.destructiveConfirmation).destructive, true);
  assert.equal(classifyMutation("DROP INDEX idx_notes", DATABASE_ADMIN_LIMITS.destructiveConfirmation).destructive, true);
});

test("rejects multiple statements and comments", () => {
  assert.throws(() => classifyMutation("DELETE FROM notes WHERE id = 1; DROP TABLE notes", "ECHO_CONFIRM_DESTRUCTIVE"), /one SQL statement/);
  assert.throws(() => classifyMutation("DELETE FROM notes WHERE id = 1 -- comment", "ECHO_CONFIRM_DESTRUCTIVE"), /comments/);
});

import { runDatabaseAgent } from "../src/database-admin.js";

test("AI database agent can complete a read-only schema review", async () => {
  const env = {
    DB_MAIN: { prepare() { return { all: async () => ({ results: [] }) }; } },
    AI: { run: async () => ({ response: JSON.stringify({ done: true, summary: "المخطط متاح ولا توجد جداول." }) }) }
  };
  const result = await runDatabaseAgent(env, { target: "primary", goal: "افحص مخطط قاعدة البيانات" }, "test-request");
  assert.equal(result.completed, true);
  assert.equal(result.outcomes[0].status, "complete");
});

test("AI database agent does not execute writes without allowWrites", async () => {
  const env = {
    DB_MAIN: { prepare() { return { all: async () => ({ results: [] }), run: async () => { throw new Error("must not execute"); } }; } },
    AI: { run: async () => ({ response: JSON.stringify({
      done: false,
      summary: "يوجد إجراء مطلوب.",
      action: { type: "execute", sql: "UPDATE sample SET value = 2 WHERE id = 1", params: [] }
    }) }) }
  };
  const result = await runDatabaseAgent(env, { target: "primary", goal: "حدّث السجل" }, "test-request");
  assert.equal(result.pendingApproval, true);
  assert.equal(result.proposedAction.type, "execute");
});
