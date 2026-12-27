import assert from "node:assert/strict";
import {
  getOrCreateConversation,
  loadTrustedConversationHistory,
  saveConversationMessages,
  listConversations,
  getConversation,
  deleteConversation
} from "../src/conversations/conversation-core.js";

const calls = [];
let firstResult = null;
let allResult = [];
let batchStatements = [];
const db = {
  prepare(sql) {
    const q = { sql, values: [] };
    calls.push(q);
    return {
      bind(...values) {
        q.values = values;
        return {
          sql,
          values,
          async first() { return firstResult; },
          async all() { return { results: allResult }; },
          async run() { return { success: true }; }
        };
      }
    };
  },
  async batch(statements) {
    batchStatements = statements;
    return statements.map(() => ({ success: true }));
  }
};
const env = { DB: db };

// Existing conversation access is always scoped to the owning visitor.
firstResult = { conversation_id: "conv-A" };
assert.equal(await getOrCreateConversation(env, "visitor-A", "conv-A", "title"), "conv-A");
assert.match(calls.at(-1).sql, /WHERE conversation_id = \?\s+AND visitor_id = \?/);
assert.deepEqual(calls.at(-1).values, ["conv-A", "visitor-A"]);

// A foreign or missing conversation is rejected.
firstResult = null;
await assert.rejects(
  () => getOrCreateConversation(env, "visitor-B", "conv-A", "title"),
  error => error.status === 404
);

// New conversation creation uses a generated ID and binds the owner.
const created = await getOrCreateConversation(env, "visitor-A", null, "  تجربة محادثة  ");
assert.equal(typeof created, "string");
assert.ok(created.length > 10);
assert.match(calls.at(-1).sql, /INSERT INTO conversations/);
assert.deepEqual(calls.at(-1).values.slice(1), ["visitor-A", "تجربة محادثة"]);

// History query is owner-scoped, bounded, role-filtered, and returned oldest-first.
allResult = [
  { role: "assistant", content: "الرد الثاني" },
  { role: "system", content: "يجب استبعاده" },
  { role: "user", content: "السؤال الأول" }
];
const history = await loadTrustedConversationHistory(env, "visitor-A", "conv-A", 500);
assert.deepEqual(history, [
  { role: "user", content: "السؤال الأول" },
  { role: "assistant", content: "الرد الثاني" }
]);
assert.match(calls.at(-1).sql, /WHERE visitor_id = \?\s+AND conversation_id = \?/);
assert.deepEqual(calls.at(-1).values, ["visitor-A", "conv-A", 19]);

// Message writes and conversation timestamp update are batched atomically.
await saveConversationMessages(env, "visitor-A", "conv-A", "سؤال المستخدم", "رد ECHO");
assert.equal(batchStatements.length, 3);
assert.match(batchStatements[0].sql, /INSERT INTO messages/);
assert.deepEqual(batchStatements[0].values.slice(1, 4), ["conv-A", "visitor-A", "user"]);
assert.deepEqual(batchStatements[1].values.slice(1, 4), ["conv-A", "visitor-A", "assistant"]);
assert.match(batchStatements[2].sql, /UPDATE conversations/);
assert.deepEqual(batchStatements[2].values, ["conv-A", "visitor-A"]);

// Listing is visitor-scoped and pagination is clamped.
allResult = [{ conversation_id: "conv-A" }];
const page = await listConversations(env, "visitor-A", new URL("https://echo.test/conversations?offset=-9"));
assert.equal(page.offset, 0);
assert.equal(page.limit, 50);
assert.match(calls.at(-1).sql, /WHERE c.visitor_id = \?/);
assert.deepEqual(calls.at(-1).values, ["visitor-A", 50, 0]);

// Conversation and messages are both scoped to the same owner.
firstResult = { conversation_id: "conv-A", title: "عنوان" };
allResult = [{ message_id: "m1", role: "user", content: "مرحبا" }];
const detail = await getConversation(env, "visitor-A", "conv-A");
assert.equal(detail.conversation.conversation_id, "conv-A");
assert.equal(detail.messages.length, 1);
assert.deepEqual(calls.at(-1).values, ["conv-A", "visitor-A"]);

// Explicit deletion removes only this owner's messages and conversation.
firstResult = { conversation_id: "conv-A" };
const deleted = await deleteConversation(env, "visitor-A", { conversationId: "conv-A" });
assert.equal(deleted.deleted, true);
assert.equal(batchStatements.length, 2);
assert.match(batchStatements[0].sql, /DELETE FROM messages/);
assert.deepEqual(batchStatements[0].values, ["conv-A", "visitor-A"]);
assert.match(batchStatements[1].sql, /DELETE FROM conversations/);
assert.deepEqual(batchStatements[1].values, ["conv-A", "visitor-A"]);

firstResult = null;
await assert.rejects(
  () => deleteConversation(env, "visitor-B", { conversationId: "conv-A" }),
  error => error.status === 404
);

console.log("ECHO conversation core tests passed.");
