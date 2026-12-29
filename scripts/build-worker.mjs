import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = resolve(root, "worker-cloudflare-editor.js");
const output = resolve(root, "dist/worker-cloudflare-dashboard.mjs");

mkdirSync(dirname(output), { recursive: true });

// Pin the bundler so the same source produces a reproducible deployment artifact.
// Use a shell so Windows can resolve npm.cmd while Unix resolves npm.
const quote = (value) => '"' + String(value).replace(/"/g, '\\"') + '"';
const command = [
  "npm exec --yes --package=esbuild@0.25.12 -- esbuild",
  quote(entry),
  "--bundle",
  "--format=esm",
  "--platform=browser",
  "--target=es2022",
  "--legal-comments=none",
  "--outfile=" + quote(output)
].join(" ");

execSync(command, {
  cwd: root,
  stdio: "inherit",
  shell: true
});

const bytes = readFileSync(output);
const source = bytes.toString("utf8");
if (!source.includes("fetch(request") && !source.includes("fetch:")) {
  throw new Error("Bundled Worker is missing its fetch handler.");
}
if (!source.includes("Not found")) {
  throw new Error("Bundled Worker failed the expected source-integrity marker.");
}

const digest = createHash("sha256").update(bytes).digest("hex");
console.log("ECHO Cloudflare Worker bundle ready.");
console.log("Output: dist/worker-cloudflare-dashboard.mjs");
console.log("Bytes: " + statSync(output).size);
console.log("SHA-256: " + digest);
