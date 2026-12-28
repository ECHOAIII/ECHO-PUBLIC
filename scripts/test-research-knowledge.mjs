import assert from "node:assert/strict";
import { buildResearchKnowledge, persistResearchSources, retrieveResearchKnowledge } from "../src/memory/research-knowledge.mjs";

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
                source_id: "source-a",
                title: "Cloudflare Workers documentation",
                url: "https://developers.cloudflare.com/workers/",
                domain: "developers.cloudflare.com",
                snippet: "Cloudflare Workers run JavaScript at the edge. Workers support durable application logic.",
                retrieved_at: "2026-12-28 12:00:00",
                metadata_json: JSON.stringify({ concepts: ["cloudflare", "workers", "javascript"], claims: ["Workers run JavaScript at the edge."] })
              }, {
                source_id: "source-b",
                title: "Cloudflare Durable Objects",
                url: "https://developers.cloudflare.com/durable-objects/",
                domain: "developers.cloudflare.com",
                snippet: "Durable Objects coordinate state with Cloudflare Workers.",
                retrieved_at: "2026-12-27 12:00:00",
                metadata_json: JSON.stringify({ concepts: ["cloudflare", "workers", "state"], claims: ["Durable Objects coordinate state with Cloudflare Workers."] })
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
assert.equal(found.length, 2);
assert.match(found[0].url, /^https:\/\//);
assert.equal(found[0].claims.length, 1);
assert.equal(found[0].related_sources.length, 1);
assert.ok(found[0].related_sources[0].shared_concepts.includes("cloudflare"));
const built = buildResearchKnowledge({
  title: "Cloudflare Workers",
  url: "https://developers.cloudflare.com/workers/",
  text: "Cloudflare Workers run JavaScript at the edge. They support durable application logic."
}, "Cloudflare Workers");
assert.ok(built.concepts.includes("cloudflare"));
assert.ok(built.claims.some(claim => claim.includes("JavaScript")));
assert.equal(built.version, 2);
const lookup = calls.find(call => call.kind === "all");
assert.ok(lookup.sql.includes("visitor_id = ?"));
assert.equal(lookup.values[0], "visitor-a");
assert.ok(lookup.values.includes("%cloudflare%"));

console.log("PASS: research knowledge persistence, URL validation, owner-scoped retrieval.");
