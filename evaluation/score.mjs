import fs from "node:fs";

const benchmark = JSON.parse(fs.readFileSync(new URL("./benchmark.json", import.meta.url), "utf8"));
const inputPath = process.argv[2];
if (!inputPath) {
  console.error("Usage: node evaluation/score.mjs responses.json");
  process.exit(2);
}
const input = JSON.parse(fs.readFileSync(inputPath, "utf8"));
if (!Array.isArray(input.results)) throw new Error("responses.json must contain a results array.");

const caseMap = new Map(benchmark.cases.map(item => [item.id, item]));
const seen = new Set();
const validRatings = ["correctness", "completeness", "grounding", "clarity"];
const categoryScores = new Map();
let scoredCases = 0, skippedCases = 0, invalidCases = 0;

for (const result of input.results) {
  if (!result || !caseMap.has(result.id) || seen.has(result.id)) {
    invalidCases++;
    continue;
  }
  seen.add(result.id);
  if (result.status === "skipped") { skippedCases++; continue; }
  if (result.status !== "scored" || !result.ratings) { invalidCases++; continue; }

  const values = validRatings.map(key => result.ratings[key]);
  if (values.some(value => !Number.isInteger(value) || value < 0 || value > 4)) {
    invalidCases++;
    continue;
  }
  const item = caseMap.get(result.id);
  const score = values.reduce((sum, value) => sum + value, 0) / values.length;
  const bucket = categoryScores.get(item.category) || { total: 0, count: 0 };
  bucket.total += score;
  bucket.count++;
  categoryScores.set(item.category, bucket);
  scoredCases++;
}

const weightTotal = Object.values(benchmark.category_weights).reduce((a,b) => a+b, 0);
let weighted = 0, usedWeight = 0;
const categories = {};
for (const [category, weight] of Object.entries(benchmark.category_weights)) {
  const bucket = categoryScores.get(category);
  if (!bucket) {
    categories[category] = {weight, score:null, normalized:null, tested:0};
    continue;
  }
  const average = bucket.total / bucket.count;
  categories[category] = {
    weight,
    score:Number(average.toFixed(2)),
    normalized:Number((average / 4 * 100).toFixed(1)),
    tested:bucket.count
  };
  weighted += (average / 4 * 100) * weight;
  usedWeight += weight;
}

const report = {
  benchmark:benchmark.version,
  system:input.system || "unspecified",
  version:input.version || "unspecified",
  tested_at:input.tested_at || "unspecified",
  scored_cases:scoredCases,
  skipped_cases:skippedCases,
  invalid_cases:invalidCases,
  total_cases:benchmark.cases.length,
  weighted_score_available_categories: usedWeight ? Number((weighted / usedWeight).toFixed(1)) : null,
  weight_coverage_percent:Number((usedWeight / weightTotal * 100).toFixed(1)),
  categories
};
console.log(JSON.stringify(report, null, 2));
if (invalidCases) process.exitCode = 1;
