import assert from "node:assert/strict";
import {
  buildTemporalMemoryTimeline,
  formatTemporalMemoryContext
} from "../src/memory/temporal-context.mjs";

const memories = [
  { id: 1, category: "project", created_at: "2026-12-01T10:00:00.000Z", content: "بدأت مشروع ECHO في 2026-11-20" },
  { id: 2, category: "project", created_at: "2026-12-03T10:00:00.000Z", content: "قررت اعتماد واجهة جديدة لمشروع ECHO" },
  { id: 3, category: "project", created_at: "2026-12-05T10:00:00.000Z", content: "حاليا أعمل على مشروع ECHO، وهناك مشكلة في النشر" },
  { id: 4, category: "education", created_at: "2026-12-02T10:00:00.000Z", content: "بدأت أتعلم Java" },
  { id: 5, category: "project", created_at: "2026-12-06T10:00:00.000Z", content: "سوف أنهي مشروع ECHO في 2027-01-15" },
  { id: 6, category: "general", content: "معلومة دون تاريخ تسجيل" }
];
const graph = {
  nodes: [
    { id: "1", entities: ["echo"] },
    { id: "2", entities: ["echo"] },
    { id: "3", entities: ["echo"] },
    { id: "4", entities: ["java"] },
    { id: "5", entities: ["echo"] }
  ],
  edges: [
    { source: "1", target: "2", type: "same_entity", confidence: 0.88 },
    { source: "2", target: "3", type: "possible_update", confidence: 0.7 },
    { source: "3", target: "5", type: "same_entity", confidence: 0.88 }
  ]
};
const timeline = buildTemporalMemoryTimeline(memories, graph, {
  now: Date.parse("2026-12-31T00:00:00.000Z"),
  maxEvents: 20,
  selectedIds: ["2"]
});
assert.deepEqual(timeline.events.map(item => item.id), ["1", "2", "3", "5"]);
assert.equal(timeline.eventCount, 4);
assert.equal(timeline.events[0].eventType, "start");
assert.equal(timeline.events[0].eventDate, "2026-11-20");
assert.equal(timeline.events[1].eventType, "decision");
assert.equal(timeline.events[2].eventType, "blocker");
assert.equal(timeline.events[2].relativeCue, "حاليًا بحسب نص الذكرى");
assert.equal(timeline.events[3].eventType, "plan");
assert.equal(timeline.events[3].isFutureDated, true);
assert.ok(timeline.transitions.some(item => item.earlierId === "2" && item.laterId === "3"));

const rendered = formatTemporalMemoryContext(timeline, null, { maxEvents: 10 });
assert.match(rendered, /تاريخ تسجيلها/);
assert.match(rendered, /تاريخ الحدث المذكور: 2026-11-20/);
assert.match(rendered, /لا تعتبره حدثًا وقع/);
assert.match(rendered, /لا تستنتج أن خطة نُفذت/);
assert.equal(formatTemporalMemoryContext({ events: [] }), "");
assert.equal(buildTemporalMemoryTimeline([], graph).eventCount, 0);

console.log("ECHO temporal memory context tests passed.");
