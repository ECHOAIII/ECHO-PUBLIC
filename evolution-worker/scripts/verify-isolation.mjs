import { readFile } from "node:fs/promises";

const config = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
const runtime = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const activeConfig = config
  .split("\n")
  .map(line => line.replace(/#.*/, "").trim())
  .filter(Boolean)
  .join("\n");

const forbiddenBindings = [
  /^\[\[?\s*d1_databases\s*\]\]?$/im,
  /^\[\[?\s*r2_buckets\s*\]\]?$/im,
  /^\[\[?\s*kv_namespaces\s*\]\]?$/im,
  /^\[\[?\s*durable_objects\s*\]\]?$/im,
  /^\[\[?\s*services\s*\]\]?$/im,
  /^\[\[?\s*queues\s*\]\]?$/im
];

for (const pattern of forbiddenBindings) {
  if (pattern.test(activeConfig)) {
    throw new Error("Evolution Worker must not declare storage, database, queue, or service bindings.");
  }
}

if (!/^\[ai\]$/m.test(activeConfig) || !/^binding\s*=\s*"AI"$/m.test(activeConfig)) {
  throw new Error("The isolated Workers AI binding is missing.");
}

const runtimeBindings = [...runtime.matchAll(/\benv\.([A-Z][A-Z0-9_]*)\b/g)].map(match => match[1]);
const allowedRuntimeBindings = new Set([
  "AI", "GITHUB_TOKEN", "EVOLUTION_INGEST_SECRET", "EVOLUTION_DB_ADMIN_SECRET",
  "DB_MAIN",
  ...Array.from({ length: 9 }, (_, i) => "DB_SHARD_" + String(i + 1).padStart(2, "0"))
]);
const unexpected = [...new Set(runtimeBindings)].filter(name => !allowedRuntimeBindings.has(name));
if (unexpected.length) {
  throw new Error("Unexpected runtime binding(s): " + unexpected.join(", "));
}

const expectedD1 = ["DB_MAIN", ...Array.from({ length: 9 }, (_, i) => "DB_SHARD_" + String(i + 1).padStart(2, "0"))];
const configuredD1 = [...activeConfig.matchAll(/^binding\\s*=\\s*"(DB_[A-Z0-9_]+)"$/gm)].map(match => match[1]);
for (const binding of expectedD1) {
  if (!configuredD1.includes(binding)) throw new Error("Missing expected D1 binding: " + binding);
}
if (configuredD1.length !== expectedD1.length) throw new Error("Unexpected D1 binding detected.");
console.log("Evolution isolation verified: exactly ten approved D1 bindings; no other storage or service bindings.");
