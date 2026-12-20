// Live NEAR AI test. Skipped (reported PENDING) when NEAR_AI_API_KEY is absent.
// Run with:  $env:NEAR_AI_API_KEY="..." ; npm --workspace backend test
// The key is never printed. Only the resulting verdict and receipt summary show.
import test from "node:test";
import assert from "node:assert/strict";
import { evaluateDocument } from "../backend/src/evaluator.mjs";
import { verifyReceiptOffline } from "../backend/src/receipt-verify.mjs";
import { MAX_TOKENS } from "../backend/src/config.mjs";

const DOC = [
  "EMPLOYMENT AND INCOME STATEMENT",
  "Applicant: Rahmat Hidayat",
  "Monthly base salary: Rp 15.000.000",
  "Employment type: permanent, 3 years tenure",
  "Reference ID: 3174012345670001",
].join("\n");

const hasKey = Boolean(process.env.NEAR_AI_API_KEY || process.env.NEARAI_API_KEY);

async function evaluateWithRetry(attempts = 2) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await evaluateDocument(DOC, { env: process.env });
    } catch (err) {
      lastErr = err;
      // Only transient transport failures are retried; timeouts and verifier failures fail immediately.
      if (err?.code === "LIVE_TIMEOUT") throw err;
      if (i < attempts) await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw lastErr;
}

test("MAX_TOKENS is at least 1500 so reasoning does not truncate the JSON answer", () => {
  assert.ok(MAX_TOKENS >= 1500, `MAX_TOKENS=${MAX_TOKENS}`);
});

test("LIVE: NEAR AI Private Inference returns graded JSON plus verified receipt", { skip: hasKey ? false : "PENDING: NEAR_AI_API_KEY not set" }, async () => {
  const out = await evaluateWithRetry();
  assert.equal(out.mode, "live");
  const r = out.receipt;
  assert.ok(["A", "B", "C", "D"].includes(r.grade));
  assert.equal(/\d/.test(r.reason), false, "reason must not repeat sensitive numbers");
  assert.ok(r.completionId && r.completionId.startsWith("mock-") === false);
  assert.equal(r.sdkVerified, true);
  assert.equal(r.signatureKind, "provider_tee");
  assert.ok(r.signingAddress);
  assert.ok(r.signedText);
  assert.ok(r.signature);
  assert.equal(r.scheme, "sv2");
  assert.ok(r.usage && Number(r.usage.prompt_tokens) > 0 && Number(r.usage.completion_tokens) > 0, "usage recorded");
  assert.ok(typeof r.costEstimateUsd === "number" && r.costEstimateUsd >= 0, "cost estimate recorded");
  assert.notEqual(out.finishReason, "length", "JSON answer must not be cut off by max_tokens");
  const offline = verifyReceiptOffline(r);
  assert.equal(offline.verified, true, JSON.stringify(offline.checks.filter((c) => !c.ok)));
  assert.equal(offline.checks.find((c) => c.id === "signature_valid").ok, true);
  // A tampered reason must break the commitment (scheme sv2 binds the reason).
  const tampered = verifyReceiptOffline({ ...r, reason: "Tampered reason text." });
  assert.equal(tampered.verified, false);
  assert.equal(tampered.checks.find((c) => c.id === "commitment_recomputed").ok, false);
  console.log(`LIVE result: grade=${r.grade} signatureKind=${r.signatureKind} algo=${r.signingAlgo} completion=${r.completionId}`);
});
