import assert from "node:assert/strict";
import {
  getFileExtension,
  truncateExtractedText,
  decodeRtf,
  extractFile,
  fallbackExtractText
} from "../src/files/browser-extractor.js";

assert.equal(getFileExtension("REPORT.PDF"), "pdf");
assert.equal(getFileExtension("archive.tar.gz"), "gz");
assert.equal(getFileExtension("README"), "readme");
assert.equal(truncateExtractedText("abcdef", 3), "abc");
assert.equal(truncateExtractedText("abcdef", 999999), "abcdef");
assert.equal(truncateExtractedText("x".repeat(40000), 999999).length, 30000);
assert.equal(decodeRtf("{\\rtf1 Hello\\par World}"), "Hello\nWorld");
assert.equal(decodeRtf("caf\\'e9"), "café");

const textFile = {
  name: "notes.txt",
  size: 14,
  type: "text/plain",
  async text() { return "ECHO file reader"; }
};
assert.equal(await extractFile(textFile), "ECHO file reader");
assert.equal(await fallbackExtractText(textFile), "ECHO file reader");

await assert.rejects(
  () => extractFile({ name: "large.pdf", size: 10 * 1024 * 1024 + 1 }),
  /أكبر من 10 ميجابايت/
);
await assert.rejects(
  () => extractFile({ name: "legacy.doc", size: 100 }),
  /تنسيق Microsoft Office قديم/
);
await assert.rejects(
  () => extractFile({ name: "unknown.bin", size: 100 }),
  /صيغة الملف غير مدعومة/
);

console.log("ECHO browser file extraction core tests passed.");
