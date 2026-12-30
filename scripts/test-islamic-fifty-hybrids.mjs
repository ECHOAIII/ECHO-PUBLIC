import assert from "node:assert/strict";
import {buildIslamicFiftyHybridsInstruction,selectIslamicHybridRoles,ISLAMIC_HYBRID_ROLE_COUNT} from "../src/brain/islamic-fifty-hybrids.js";
assert.equal(ISLAMIC_HYBRID_ROLE_COUNT,50);
assert.ok(selectIslamicHybridRoles("اشرح اختلاف المذاهب في الصلاة").length>5);
assert.equal(selectIslamicHybridRoles("كيف أنظم وقتي؟").length,0);
const p=buildIslamicFiftyHybridsInstruction({text:"ما صحة هذا الحديث؟"});
for(const x of ["لا تختلق آية","لا تفترض انتماء المستخدم","العدسات النشطة"])assert.ok(p.includes(x));
console.log("ECHO fifty Islamic hybrid tests passed.");