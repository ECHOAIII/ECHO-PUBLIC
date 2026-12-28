import assert from "node:assert/strict";
import { persistResearchSources, retrieveResearchKnowledge } from "../src/memory/research-knowledge.mjs";

const calls = [];
const env = {
  DB: {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              calls.push({ kind: "first", sql, values });
              return null;
            },
            async run() {
              calls.push({ kind: "run", sql, values });
              return { success: true };
            },
            async all() {
              calls.push({ kind: "all", sql, values });
              return { results: [{
                title: "Cloudflare Workers documentation",
                url: "https://developers.cloudflare.com/workers/",
                domain: "developers.cloudflare.com",
                snippet: "Workers run JavaScript at the edge and support durable application logic.",
                retrieved_at: "2026-12-28 12:00:00"
              }] };
            }
          };
        }
      };
    }
  }
};

const saved = await persistResearchSources(env, "visitor-a", "conversation-a", [
  { title: "Cloudflare Workers documentation", url: "https://developers.cloudflare.com/workers/", text: "Workers run JavaScript at the edge and support durable application logic. ".repeat(3) },
  { title: "Bad URL", url: "javascript:alert(1)", text: "This should never be stored. ".repeat(5) }
], "Cloudflare Workers edge runtime");

assert.equal(saved.saved, 1);
assert.equal(saved.skipped, 1);
assert.ok(calls.some(call => call.kind === "run" && call.sql.includes("INSERT INTO web_sources")));
assert.ok(!calls.some(call => call.values?.includes("javascript:alert(1)")));

const found = await retrieveResearchKnowledge(env, "visitor-a", "Cloudflare Workers edge runtime", 5);
assert.equal(found.length, 1);
assert.match(found[0].url, /^https:\/\//);
const lookup = calls.find(call => call.kind === "all");
assert.ok(lookup.sql.includes("visitor_id = ?"));
assert.equal(lookup.values[0], "visitor-a");
assert.ok(lookup.values.includes("%cloudflare%"));

console.log("PASS: research knowledge persistence, URL validation, owner-scoped retrieval.");
