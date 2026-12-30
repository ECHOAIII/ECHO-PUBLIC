import assert from "node:assert/strict";
import { buildVoiceInteractionInstruction } from "../src/voice/voice-intelligence.js";

const instruction = buildVoiceInteractionInstruction({ language: "ar", dialect: "ar-EG" });
for (const phrase of [
  "محادثة حية لا كإملاء نصي",
  "أوقف دورك فوراً",
  "إيقاع طبيعي",
  "المصرية",
  "اطلب إعادة الجزء المحدد",
  "لا تؤخر الرد الصوتي",
  "إصلاح الحوار",
  "الذاكرة العاملة",
  "تبديل اللغة",
  "التعامل مع الأسماء والأرقام",
  "المحادثات الطويلة",
  "المهام التي تستغرق وقتاً",
  "النطق الذكي",
  "التحكم في الإيقاع",
  "الاستجابة للانفعال",
  "حدود الثقة",
  "الأمان في الصوت",
  "الاستمرارية",
  "موافقة المستخدم"
]) assert.ok(instruction.includes(phrase), "Missing live voice behavior: " + phrase);
assert.ok(buildVoiceInteractionInstruction({ language: "en", dialect: "en-US" }).includes("اللهجة المفضلة عند انطباقها: en-US"));
assert.ok(buildVoiceInteractionInstruction({ language: "invalid!", dialect: "bad dialect" }).includes("إعداد اللغة الافتراضي: ar؛ اللهجة المفضلة عند انطباقها: ar-EG"));
console.log("ECHO live voice intelligence policy tests passed.");
