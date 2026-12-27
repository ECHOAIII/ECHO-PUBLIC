import test from "node:test";
import assert from "node:assert/strict";
import { validateExtensionSource } from "../src/extension-editor.js";

test("accepts bounded pure extension modules", () => {
  assert.doesNotThrow(() => validateExtensionSource("export function classify(value) { return value === 1; }"));
});

test("rejects unbounded loops, timers, async work, and promises", () => {
  for (const source of [
    "export function run() { while (true) {} }",
    "export function run() { for (;;) {} }",
    "export function run() { setTimeout(() => {}, 1); }",
    "export async function run() { await Promise.resolve(); }",
    "export const pending = Promise.resolve(1);"
  ]) assert.throws(() => validateExtensionSource(source), /forbidden runtime capability/);
});

test("rejects direct recursion in exported functions", () => {
  assert.throws(
    () => validateExtensionSource("export function repeat() { return repeat(); }"),
    /Recursive extension functions/
  );
});

test("rejects oversized and empty extension source", () => {
  assert.throws(() => validateExtensionSource(" "), /empty/);
  assert.throws(() => validateExtensionSource("x".repeat(50001)), /size limit/);
});
