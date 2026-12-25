import test from "node:test";
import assert from "node:assert/strict";
import { validatePatch, isRepairableFilePath } from "../src/repair.js";

const source = [
  "<!doctype html>",
  "<html lang=\"ar\">",
  "<head><title>ECHO</title></head>",
  "<body>",
  "<main><h1>Welcome to ECHO</h1></main>",
  "<script>window.echoReady = true;</script>",
  "</body>",
  "</html>"
].join("\n");

const makePatch = (before, after) => ({
  before,
  after,
  reason: "Correct a visible label."
});

test("allows a unique visible text-only replacement", () => {
  const result = validatePatch(
    makePatch("Welcome to ECHO", "Welcome to ECHO AI"),
    source
  );
  assert.match(result.updated, /Welcome to ECHO AI/);
  assert.equal(result.reason, "Correct a visible label.");
});

test("locks the file allowlist to index.html", () => {
  assert.equal(isRepairableFilePath("index.html"), true);
  assert.equal(isRepairableFilePath("src/index.js"), false);
  assert.throws(
    () => validatePatch(makePatch("Welcome to ECHO", "Hello from ECHO"), source, "src/index.js"),
    /allowlist/
  );
});

test("rejects changes that add or modify HTML tags or attributes", () => {
  assert.throws(
    () => validatePatch(makePatch("Welcome to ECHO", "<script>alert(1)</script>"), source),
    /HTML tags and attributes are locked/
  );
});

test("rejects a patch that changes an existing tag", () => {
  assert.throws(
    () => validatePatch(makePatch("<h1>Welcome to ECHO</h1>", "<h2>Welcome to ECHO</h2>"), source),
    /HTML tags and attributes are locked/
  );
});

test("rejects non-unique source matches", () => {
  const repeated = source + "\n<!-- Welcome to ECHO -->";
  assert.throws(
    () => validatePatch(makePatch("Welcome to ECHO", "Hello from ECHO"), repeated),
    /exactly one unique/
  );
});

test("rejects extra model-controlled fields", () => {
  assert.throws(
    () => validatePatch({
      ...makePatch("Welcome to ECHO", "Hello from ECHO"),
      target: "evolution-worker/src/index.js"
    }, source),
    /exactly before, after, and reason/
  );
});

test("rejects oversized and empty patches", () => {
  assert.throws(
    () => validatePatch(makePatch("Welcome to ECHO", ""), source),
    /replacement or reason is invalid/
  );
  assert.throws(
    () => validatePatch(makePatch("x".repeat(18001), "replacement"), source),
    /outside the allowed size/
  );
});

test("rejects changes inside executable script content", () => {
  assert.throws(
    () => validatePatch(
      makePatch("window.echoReady = true;", "window.echoReady = false;"),
      source
    ),
    /Executable, hidden, metadata, and form-content blocks are locked/
  );
});

test("rejects changes inside style and form-content blocks", () => {
  const protectedSource = source.replace(
    "</body>",
    "<style>.echo { color: red; }</style><textarea>private form value</textarea></body>"
  );
  assert.throws(
    () => validatePatch(
      makePatch(".echo { color: red; }", ".echo { color: blue; }"),
      protectedSource
    ),
    /Executable, hidden, metadata, and form-content blocks are locked/
  );
  assert.throws(
    () => validatePatch(
      makePatch("private form value", "changed form value"),
      protectedSource
    ),
    /Executable, hidden, metadata, and form-content blocks are locked/
  );
});
