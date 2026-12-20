// Document evaluation: live NEAR AI Private Inference (TEE) when NEAR_AI_API_KEY
// is set, otherwise an explicitly labeled MOCK evaluation. Live failures are
// surfaced as errors and never silently downgraded to mock.
import { InferenceClient } from "@nearai/inference-sdk/node";
import { MODEL_ID, NEAR_BASE_URL, MAX_TOKENS, getNearApiKey } from "./config.mjs";
import { buildMessages, parseVerdict, GENERIC_REASON } from "./prompt.mjs";
import { sha256Hex, randomSalt } from "./commitment.mjs";
import { buildLiveReceipt, buildMockReceipt } from "./receipt.mjs";

export const MAX_DOCUMENT_CHARS = 200_000;

export function assertDocument(documentText) {
  if (typeof documentText !== "string" || documentText.trim().length === 0) {
    throw Object.assign(new Error("Field 'document' must be a non-empty string"), { status: 400 });
  }
  if (documentText.length > MAX_DOCUMENT_CHARS) {
    throw Object.assign(new Error(`Document too large (max ${MAX_DOCUMENT_CHARS.toLocaleString("en-US")} characters)`), { status: 413 });
  }
}

function contentOf(completion) {
  const c = completion?.choices?.[0]?.message?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === "string" ? p : p?.text || "")).join("");
  return "";
}

// Live call: SDK verifies gateway + model attestation before the prompt (e2ee)
// and verifies the response signature with verifyResponse() before we accept it.
export async function evaluateLive(documentText, { apiKey }) {
  const client = new InferenceClient({ baseUrl: NEAR_BASE_URL, apiKey, e2ee: true });
  const completion = await client.chat.completions.create({
    model: MODEL_ID,
    messages: buildMessages(documentText),
    max_tokens: MAX_TOKENS,
    response_format: { type: "json_object" },
  });
  const content = contentOf(completion);
  const finishReason = completion?.choices?.[0]?.finish_reason ?? null;
  const usage = completion?.usage ?? null;
  const verification = await client.verifyResponse(completion.id);
  const evaluation = parseVerdict(content, documentText);
  if (verification?.signatureKind !== "provider_tee" && verification?.signatureKind !== "gateway") {
    throw new Error("NEAR verification returned an unknown signature kind");
  }
  const receipt = buildLiveReceipt({
    evaluation,
    completion,
    verification,
    documentText,
    salt: randomSalt(),
    createdAt: new Date().toISOString(),
    usage,
  });
  try {
    client.clearResponseCache?.();
  } catch {
    // cache release only
  }
  return { receipt, content, verification, finishReason };
}

const MOCK_GRADES = ["A", "B", "C", "D"];

// Mock evaluation for development without an API key. Clearly labeled MOCK.
export function evaluateMock(documentText) {
  const h = sha256Hex(documentText);
  const idx = parseInt(h.slice(2, 4), 16) % MOCK_GRADES.length;
  const grade = MOCK_GRADES[idx];
  const evaluation = { grade, reason: GENERIC_REASON[grade], redacted: false };
  const completionId = "mock-" + h.slice(2, 18);
  const content = JSON.stringify({ grade, reason: evaluation.reason });
  const receipt = buildMockReceipt({
    evaluation,
    completionId,
    content,
    documentText,
    salt: randomSalt(),
    createdAt: new Date().toISOString(),
  });
  return { receipt, content, verification: null };
}

// Run fn with a hard deadline. On timeout throw an explicit 504 error.
export async function withTimeout(promiseFactory, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const seconds = Math.round(timeoutMs / 1000);
      reject(
        Object.assign(new Error(`${label} timed out after ${seconds}s. No mock fallback was used; try again.`), {
          status: 504,
          code: "LIVE_TIMEOUT",
          live: true,
        }),
      );
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([promiseFactory(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function evaluateDocument(documentText, options = {}) {
  assertDocument(documentText);
  const env = options.env || process.env;
  const apiKey = getNearApiKey(env);
  if (!apiKey) {
    const out = evaluateMock(documentText);
    return { ...out, mode: "mock" };
  }
  const liveFn = options.liveFn || evaluateLive;
  const timeoutMs = Number(env.EVAL_TIMEOUT_MS) > 0 ? Number(env.EVAL_TIMEOUT_MS) : 240_000;
  try {
    const out = await withTimeout(() => liveFn(documentText, { apiKey }), timeoutMs, "NEAR live inference");
    return { ...out, mode: "live" };
  } catch (err) {
    // Never leak the API key or raw request content in errors.
    const safe = String(err?.message || "NEAR inference failed").replaceAll(apiKey, "[redacted]");
    const message = safe.startsWith("NEAR live inference") ? safe : "NEAR live inference failed: " + safe;
    throw Object.assign(new Error(message), {
      status: err?.status || 502,
      code: err?.code || "LIVE_FAILED",
      live: true,
    });
  }
}
