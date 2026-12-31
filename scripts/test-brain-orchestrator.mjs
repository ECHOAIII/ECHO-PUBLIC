import { normalizeUserMessage, understandUserMessage, extractMessageFeatures } from "../src/brain/message-understanding.mjs";
import { createHybridEntityProfile, buildHybridEntityInstruction, evaluateEntityAction } from "../src/brain/hybrid-entity.mjs";
import assert from "node:assert/strict";
import { planCognition, buildCognitionInstruction } from "../src/brain/orchestrator.js";
import { planAgentTeam, shouldRunAgentReview } from "../src/brain/agent-orchestrator.js";

const coding = planCognition({ text: "حلل الكود واكتشف خطأ JavaScript" });
assert.equal(coding.intent, "software_development");
assert.ok(coding.tags.includes("code"));
assert.equal(coding.reasoningEffort, "high");

const research = planCognition({ text: "ابحث عن مصادر ودراسات علمية", webSearchRequested: true });
assert.equal(research.intent, "research");
assert.ok(research.plannedTools.includes("web_search"));

const file = planCognition({ text: "لخص الملف", attachmentCount: 1 });
assert.equal(file.intent, "file_analysis");
assert.ok(file.plannedTools.includes("file_context"));

const privateImage = planCognition({ text: "حلل الصورة", imageCount: 1, imageAnalysisConsent: false });
assert.ok(privateImage.tags.includes("vision"));
assert.ok(!privateImage.plannedTools.includes("image_analysis"));
assert.ok(privateImage.constraints.some(x => x.includes("لم تُمنح موافقة")));

const allowedImage = planCognition({ text: "اشرح الصورة", imageCount: 1, imageAnalysisRequested: true, imageAnalysisConsent: true });
assert.equal(allowedImage.intent, "image_understanding");
const imageReasoning = planCognition({ text: "حلل الصورة بالتفصيل", imageCount: 1, imageAnalysisRequested: true, imageAnalysisConsent: true });
assert.equal(imageReasoning.intent, "image_understanding");
const noImageConsent = planCognition({ text: "حلل الصورة", imageCount: 0, imageAnalysisRequested: true, imageAnalysisConsent: true });
assert.ok(!noImageConsent.plannedTools.includes("image_analysis"));
assert.ok(allowedImage.plannedTools.includes("image_analysis"));

const arithmetic = planCognition({ text: "احسب المعادلة 25 + 17" });
assert.equal(arithmetic.intent, "calculation");
assert.ok(arithmetic.tags.includes("calculation"));
assert.ok(!arithmetic.tags.includes("reasoning"));

const voice = planCognition({ text: "اشرح الموضوع", voiceMode: true });
assert.equal(voice.reasoningEffort, "low");
assert.ok(voice.tags.includes("fast"));

const device = planCognition({ text: "افتح المتصفح على الجهاز" });
assert.equal(device.intent, "device_action");
assert.ok(device.constraints.some(x => x.includes("مسار تنفيذ مصرح")));

const noConsentMemory = planCognition({ text: "تذكر هذا", memoryConsent: false });
assert.ok(!noConsentMemory.plannedTools.includes("memory_context"));

const followUp = planCognition({ text: "كمل", socialConversation: true, conversationKind: "follow_up" });
assert.equal(followUp.conversationKind, "follow_up");
const followUpPrompt = buildCognitionInstruction(followUp);
assert.ok(followUpPrompt.includes("آخر سؤال وإجابة"));
assert.ok(followUpPrompt.includes("لا تبحث على الإنترنت إلا إذا طلب المستخدم البحث صراحةً"));

const complexCode = planCognition({ text: "راجع هذا الكود وأصلح أخطاء التزامن والحالات الحدية في JavaScript" });
assert.equal(complexCode.qualityReviewRequired, true);
assert.ok(complexCode.qualityReviewReasons.includes("user_requested_verification"));
const codeAgents = planAgentTeam(complexCode);
assert.ok(codeAgents.roles.includes("reviewer"));
assert.equal(shouldRunAgentReview({ cognitionPlan: complexCode, agentPlan: codeAgents }), true);

const researched = planCognition({ text: "ابحث عن أحدث الدراسات وقارن الأدلة", webSearchRequested: true });
assert.equal(researched.qualityReviewRequired, true);

const ordinary = planCognition({ text: "ما معنى كلمة الحوسبة؟" });
assert.equal(ordinary.qualityReviewRequired, false);
assert.equal(shouldRunAgentReview({ cognitionPlan: ordinary, agentPlan: planAgentTeam(ordinary) }), false);

const voiceCode = planCognition({ text: "راجع الكود بعمق", voiceMode: true });
assert.equal(voiceCode.qualityReviewRequired, false);

const prompt = buildCognitionInstruction(allowedImage);
assert.ok(prompt.includes("لا تخترع عدد محركات البحث أو النتائج أو المصادر"));
assert.ok(prompt.includes("خطة توجيه داخلية"));
assert.ok(prompt.includes("ليست درجة ثقة"));

const typoArabic = normalizeUserMessage("إزّاااي أعمل ده؟؟");
assert.ok(typoArabic.includes("ازااي"));
const correction = understandUserMessage("لا مش قصدي كده، أنا عايز ترجمة");
assert.ok(correction.signals.includes("correction"));
assert.ok(correction.signals.includes("translation"));
const contextHistory = [
  { role: "user", content: "اشرح لي الفرق بين قواعد البيانات العلائقية وغير العلائقية" },
  { role: "assistant", content: "العلائقية تعتمد على جداول مترابطة، وغير العلائقية تستخدم نماذج تخزين متنوعة." }
];
const negatedArabic = understandUserMessage("مش عايز أبحث عن ده");
assert.equal(negatedArabic.negation, true);
const assistantQuestionHistory = [
  { role: "user", content: "عايز أختار تخصص" },
  { role: "assistant", content: "هل تفضّل البرمجة أم تحليل البيانات؟" }
];
const answerToQuestion = understandUserMessage("البرمجة", { recentMessages: assistantQuestionHistory });
assert.equal(answerToQuestion.conversation.followUpKind, "answer_to_assistant_question");
const contextualFollowUp = understandUserMessage("طب والتاني؟", { recentMessages: contextHistory });
assert.equal(contextualFollowUp.conversation.followUpKind, "contextual_reference");
assert.equal(contextualFollowUp.conversation.shouldUseRecentContext, true);
const contextualCorrection = understandUserMessage("لا، قصدي الفرق في الأداء", { recentMessages: contextHistory });
assert.equal(contextualCorrection.conversation.followUpKind, "correction");
const contextualFormat = understandUserMessage("اختصر", { recentMessages: contextHistory });
assert.equal(contextualFormat.conversation.followUpKind, "format_change");
const contextualContinuation = understandUserMessage("كمل", { recentMessages: contextHistory });
assert.equal(contextualContinuation.conversation.followUpKind, "continuation");
const egyptianDialect = understandUserMessage("عايز أفهم إزاي أعمل ده دلوقتي");
assert.equal(egyptianDialect.dialect.name, "egyptian");
const gulfDialect = understandUserMessage("أبغى أعرف وش أسوي الحين");
assert.equal(gulfDialect.dialect.name, "gulf");
const quotedInsult = understandUserMessage("ترجم العبارة: تبا لك");
assert.equal(quotedInsult.tone.state, "quoted_or_playful");
assert.equal(quotedInsult.tone.directedAtAssistant, false);
const directComplaint = understandUserMessage("الرد ده سيئ ومش فاهمني");
assert.equal(directComplaint.tone.state, "frustrated");
assert.equal(directComplaint.tone.directedAtAssistant, false);
const contextualPlan = planCognition({
  text: "طب والتاني؟",
  recentMessages: contextHistory
});
assert.ok(buildCognitionInstruction(contextualPlan).includes("حلّ الإشارات والضمائر"));
assert.ok(buildCognitionInstruction(contextualPlan).includes("مؤشر اللهجة") === false);
const angry = understandUserMessage("تبا لك");
assert.equal(angry.tone.state, "frustrated");
assert.equal(angry.tone.directedAtAssistant, true);
const frustrated = understandUserMessage("أنا زهقت من الردود دي");
assert.equal(frustrated.tone.state, "frustrated");
assert.equal(frustrated.tone.directedAtAssistant, false);
const angryPlan = planCognition({ text: "تبا لك" });
assert.ok(buildCognitionInstruction(angryPlan).includes("الغضب موجّه إلى المساعد"));
assert.ok(buildCognitionInstruction(angryPlan).includes("لا تتعامل معها كتحية أو مجاملة"));

const followup = understandUserMessage("كمل");
assert.equal(followup.primaryAct, "continuation");
assert.equal(followup.shortFollowUp, true);
const mixed = understandUserMessage("ابحث عن أفضل الخيارات وقارن بينها");
assert.ok(mixed.signals.includes("research"));
assert.ok(mixed.signals.includes("comparison"));
const plannedUnderstanding = planCognition({ text: "مش شغال، صلح الخطأ ده" });
assert.ok(plannedUnderstanding.understanding.signals.includes("troubleshooting"));
assert.ok(buildCognitionInstruction(plannedUnderstanding).includes("افهم مقصد المستخدم"));


const preferences = extractMessageFeatures("اشرحلي بالتفصيل وبالمصري في جدول وللمبتدئين");
assert.equal(preferences.outputFormat, "table");
assert.equal(preferences.responseLength, "detailed");
assert.equal(preferences.tone, "casual");
assert.equal(preferences.audience, "beginner");
assert.ok(preferences.hasExplicitPreference);
const costConstraint = extractMessageFeatures("عايز حل مجاني وبدون انترنت");
assert.ok(costConstraint.constraints.includes("no_cost"));
assert.ok(costConstraint.constraints.includes("offline"));
const preferencePlan = planCognition({ text: "اكتب الكود كامل بالانجليزي وباختصار" });
assert.equal(preferencePlan.messageFeatures.outputFormat, "code");
assert.equal(preferencePlan.messageFeatures.language, "english");
assert.equal(preferencePlan.messageFeatures.responseLength, "brief");
assert.ok(buildCognitionInstruction(preferencePlan).includes("تفضيلات صياغة مستخرجة"));

const entity = createHybridEntityProfile({ intent: "creation", memoryConsent: true, hasConversationContext: true });
assert.equal(entity.name, "ECHO");
assert.equal(entity.kind, "hybrid_digital_assistant_entity");
assert.equal(entity.autonomy.databaseMutationAllowed, false);
assert.equal(entity.autonomy.spendOrSubscribe, false);
assert.ok(buildHybridEntityInstruction(entity).includes("أنت الكيان الرقمي ECHO نفسه"));
assert.equal(evaluateEntityAction({ kind: "database_schema_or_data_mutation" }).allowed, false);
assert.equal(evaluateEntityAction({ kind: "external_financial_commitment" }).requiresApproval, true);
assert.equal(evaluateEntityAction({ kind: "ordinary_analysis" }).allowed, true);
const entityPlan = planCognition({ text: "طور ECHO", memoryConsent: false });
assert.equal(entityPlan.entity.memoryMode, "session_context_only");
assert.ok(buildCognitionInstruction(entityPlan).includes("ECHO HYBRID ENTITY CORE"));
console.log("ECHO central cognition orchestrator and hybrid entity tests passed.");


