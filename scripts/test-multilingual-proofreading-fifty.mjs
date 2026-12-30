import assert from "node:assert/strict";
import {buildMultilingualProofreadingFiftyInstruction,detectResponseScripts,MULTILINGUAL_PROOFREADING_ROLE_COUNT} from "../src/brain/multilingual-proofreading-fifty.js";
assert.equal(MULTILINGUAL_PROOFREADING_ROLE_COUNT,50);
assert.ok(detectResponseScripts("مرحبا hello").includes("Arabic"));
assert.ok(detectResponseScripts("مرحبا hello").includes("Latin"));
const p=buildMultilingualProofreadingFiftyInstruction({text:"صحح this sentence مع الحفاظ على المعنى"});
for(const x of ["العدسات الخمسون","RTL/LTR","لا تغيّر أسماء الأشخاص"])assert.ok(p.includes(x));
console.log("ECHO fifty multilingual proofreading tests passed.");