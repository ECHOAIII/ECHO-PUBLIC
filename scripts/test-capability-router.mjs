import assert from "node:assert/strict";
import { rankCapabilityModels } from "../src/brain/capability-router.js";

const registry = [
  { id: "general", tags: ["general", "arabic"], priority: 100 },
  { id: "coder", tags: ["code", "reasoning"], priority: 80 },
  { id: "vision", tags: ["vision", "reasoning"], priority: 90 },
  { id: "research", tags: ["research", "reasoning"], priority: 85 }
];

assert.deepEqual(rankCapabilityModels(registry, ["code"], ["coder", "general"]), ["coder", "vision", "research"]);
assert.deepEqual(rankCapabilityModels(registry, ["vision"], []), ["vision", "research", "coder"]);
assert.deepEqual(rankCapabilityModels(registry, ["arabic"], ["missing", "general"]), ["general", "vision", "research"]);
assert.deepEqual(rankCapabilityModels(registry, ["code"], ["coder"], 1), ["coder"]);
assert.deepEqual(rankCapabilityModels(registry, ["code"], ["coder", "coder"]), ["coder", "general", "research"]);
assert.deepEqual(rankCapabilityModels([], ["code"]), []);
assert.deepEqual(rankCapabilityModels(registry, [], []), ["general", "vision", "research"]);
console.log("Capability router tests passed.");
