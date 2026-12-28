import assert from "node:assert/strict";
import { extractReadablePage, researchTerms, scoreResearchRelevance } from "../src/research/content-quality.mjs";

const cubaTerms = researchTerms("ابحث عن اللي حصل في كوبا");
assert(cubaTerms.includes("cuba"), "Arabic country alias should include Cuba");
const cubaPage = extractReadablePage(
  '<html><head><title>Latest developments in Cuba</title><style>body{color:red}</style></head><body><nav>Home Politics</nav><main><article><h1>Latest developments in Cuba</h1><p>Officials in Cuba announced new measures in Havana after a major political development.</p></article></main><script>const secret = "noise"</script></body></html>',
  "example.com",
  "ابحث عن اللي حصل في كوبا"
);
assert(cubaPage.relevance.relevant, "Cuba article should match Cuba query");
assert(!cubaPage.text.includes("body{color:red}"), "CSS must not leak into extracted text");
assert(!cubaPage.text.includes("const secret"), "scripts must not leak into extracted text");

const irrelevant = scoreResearchRelevance(
  "ابحث عن اللي حصل في كوبا",
  "eBay shipping forum about cancelling unused USPS labels and UPS tracking numbers"
);
assert.equal(irrelevant.relevant, false, "Unrelated eBay page must be rejected");

const matchTerms = researchTerms("ابحث عن نتيجة مباراة الزمالك ضد بيراميدز");
assert(matchTerms.includes("zamalek") && matchTerms.includes("pyramids"), "Arabic club names should map to common English search names");
const football = scoreResearchRelevance(
  "ابحث عن نتيجة مباراة الزمالك ضد بيراميدز",
  "Zamalek vs Pyramids FC: match result and latest football news"
);
assert.equal(football.relevant, true, "Relevant football result should pass");

console.log("Research content-quality tests passed.");
