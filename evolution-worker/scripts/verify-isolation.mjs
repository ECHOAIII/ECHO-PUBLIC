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
const allowedRuntimeBindings = new Set(["AI", "GITHUB_TOKEN", "EVOLUTION_INGEST_SECRET"]);
const unexpected = [...new Set(runtimeBindings)].filter(name => !allowedRuntimeBindings.has(name));
if (unexpected.length) {
  throw new Error("Unexpected runtime binding(s): " + unexpected.join(", "));
}

console.log("Evolution isolation verified: Workers AI only; no database or production service bindings.");
