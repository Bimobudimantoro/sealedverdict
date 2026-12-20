// Prompt builder and strict output parser for the eligibility grading model.
// The model must return only JSON: {"grade":"A|B|C|D","reason":"..."}.
// The reason must never repeat sensitive numbers (or any digits at all).

export const GRADES = ["A", "B", "C", "D"];

export const GENERIC_REASON = {
  A: "Strong eligibility shown by the submitted evidence.",
  B: "Likely eligible; the evidence supports the claim with minor gaps.",
  C: "Borderline eligibility; the submitted evidence is incomplete or weak.",
  D: "Eligibility not supported by the submitted evidence.",
};

export const SYSTEM_PROMPT = [
  "You are an eligibility grading engine.",
  "Read the submitted document and assign exactly one eligibility grade:",
  'A = clearly eligible, B = likely eligible, C = borderline or incomplete, D = not eligible or unsupported.',
  "Respond with a single JSON object and nothing else, in this exact shape:",
  '{"grade":"A","reason":"one short sentence"}',
  "Rules for reason: at most 25 words; explain only what supports or weakens eligibility.",
  "Never repeat any number, amount, salary, account number, ID number, date, name, address, or employer from the document.",
  "Do not quote the document. Never output grades other than A, B, C, or D.",
].join(" ");

export function buildMessages(documentText) {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: "Grade the eligibility of this document. Reply with JSON only.\n\n<document>\n" + documentText + "\n</document>",
    },
  ];
}

// Pull the first balanced JSON object out of a model reply (tolerates code fences).
export function extractJsonObject(raw) {
  if (typeof raw !== "string") throw new Error("Model reply is not text");
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("Model reply is not JSON");
  return JSON.parse(text.slice(start, end + 1));
}

// Collect numeric tokens from a document, e.g. "15.000.000", "Rp 9,500", "12345678".
export function extractNumericTokens(documentText) {
  const tokens = new Set();
  const re = /\d[\d.,]*\d|\d/g;
  for (const m of String(documentText).matchAll(re)) {
    const raw = m[0];
    tokens.add(raw);
    const digits = raw.replace(/[.,]/g, "");
    if (digits.length >= 3) {
      tokens.add(digits);
      // Amount written with thousand separators in the reason.
      tokens.add(digits.replace(/\B(?=(\d{3})+(?!\d))/g, "."));
      tokens.add(digits.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
    }
  }
  return tokens;
}

export function reasonLeaksDigits(reason, documentText) {
  if (/\d/.test(reason)) return true;
  const lower = reason.toLowerCase();
  for (const token of extractNumericTokens(documentText)) {
    if (token.length >= 2 && lower.includes(token)) return true;
  }
  return false;
}

// Validate and sanitize the model's JSON answer. Throws on invalid grade/shape.
export function sanitizeVerdict(parsed, documentText) {
  if (!parsed || typeof parsed !== "object") throw new Error("Verdict is not an object");
  const grade = typeof parsed.grade === "string" ? parsed.grade.trim().toUpperCase() : "";
  if (!GRADES.includes(grade)) throw new Error("Verdict grade must be one of A, B, C, D");

  let reason = typeof parsed.reason === "string" ? parsed.reason.replace(/\s+/g, " ").trim() : "";
  if (reason.length > 240) reason = reason.slice(0, 237).trimEnd() + "...";
  if (reason.length < 8) reason = GENERIC_REASON[grade];

  let redacted = false;
  if (reasonLeaksDigits(reason, documentText)) {
    reason = GENERIC_REASON[grade];
    redacted = true;
  }
  return { grade, reason, redacted };
}

export function parseVerdict(rawReply, documentText) {
  let parsed;
  try {
    parsed = extractJsonObject(rawReply);
  } catch {
    throw new Error("Model did not return valid JSON verdict");
  }
  return sanitizeVerdict(parsed, documentText);
}
