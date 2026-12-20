import test from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_PROMPT,
  GENERIC_REASON,
  GRADES,
  buildMessages,
  extractJsonObject,
  extractNumericTokens,
  reasonLeaksDigits,
  sanitizeVerdict,
  parseVerdict,
} from "../backend/src/prompt.mjs";

const DOC = "Slip gaji\nNama: Budi Santoso\nGaji pokok: Rp 15.000.000\nNIK: 3174012345670001\nRekening: 1234567890";

test("system prompt demands JSON grade A/B/C/D and no repeated numbers", () => {
  assert.match(SYSTEM_PROMPT, /\{"grade":"A","reason"/);
  assert.match(SYSTEM_PROMPT, /Never repeat any number/i);
  assert.deepEqual(GRADES, ["A", "B", "C", "D"]);
});

test("buildMessages sends document once after system prompt", () => {
  const msgs = buildMessages(DOC);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[1].role, "user");
  assert.ok(msgs[1].content.includes(DOC));
});

test("extractJsonObject handles plain JSON and code fences", () => {
  assert.deepEqual(extractJsonObject('{"grade":"A","reason":"ok"}'), { grade: "A", reason: "ok" });
  assert.deepEqual(extractJsonObject('```json\n{"grade":"C","reason":"partial"}\n```'), { grade: "C", reason: "partial" });
  assert.throws(() => extractJsonObject("no json here"));
});

test("parseVerdict accepts valid answers and normalizes grade case", () => {
  const v = parseVerdict('{"grade":"b","reason":"Proof of income is complete and consistent."}', DOC);
  assert.equal(v.grade, "B");
  assert.equal(v.reason, "Proof of income is complete and consistent.");
  assert.equal(v.redacted, false);
});

test("parseVerdict rejects grades outside A/B/C/D and non-JSON", () => {
  assert.throws(() => parseVerdict('{"grade":"E","reason":"x"}', DOC), /A, B, C, D/);
  assert.throws(() => parseVerdict('{"grade":"A+","reason":"x"}', DOC), /A, B, C, D/);
  assert.throws(() => parseVerdict("Grade A because rich", DOC), /valid JSON/);
  assert.throws(() => parseVerdict('["A"]', DOC), /valid JSON/);
});

test("extractNumericTokens finds amounts, IDs and plain numbers", () => {
  const tokens = extractNumericTokens(DOC);
  assert.ok(tokens.has("15.000.000"));
  assert.ok(tokens.has("15000000"));
  assert.ok(tokens.has("3174012345670001"));
  assert.ok(tokens.has("1234567890"));
});

test("reason that repeats a salary amount is redacted", () => {
  assert.equal(reasonLeaksDigits("Income of Rp 15.000.000 meets the threshold.", DOC), true);
  assert.equal(reasonLeaksDigits("Income of 15000000 meets the threshold.", DOC), true);
  const v = parseVerdict('{"grade":"A","reason":"Income Rp 15.000.000 meets the threshold."}', DOC);
  assert.equal(v.redacted, true);
  assert.equal(v.reason, GENERIC_REASON.A);
  assert.equal(/\d/.test(v.reason), false);
});

test("reason that repeats a long ID number without separators is redacted", () => {
  const v = sanitizeVerdict({ grade: "D", reason: "NIK 3174012345670001 does not match records." }, DOC);
  assert.equal(v.redacted, true);
  assert.equal(v.reason, GENERIC_REASON.D);
});

test("reason with any digit is redacted, clean reason survives", () => {
  const bad = sanitizeVerdict({ grade: "C", reason: "Document shows 3 months of statements only." }, DOC);
  assert.equal(bad.redacted, true);
  const clean = sanitizeVerdict({ grade: "C", reason: "Only partial income evidence was provided." }, DOC);
  assert.equal(clean.redacted, false);
  assert.equal(clean.reason, "Only partial income evidence was provided.");
});

test("empty or too short reason falls back to generic reason", () => {
  const v = sanitizeVerdict({ grade: "A", reason: "" }, DOC);
  assert.equal(v.reason, GENERIC_REASON.A);
});
