// Live NEAR AI test. Skipped (reported PENDING) when NEAR_AI_API_KEY is absent.
// Run with:  $env:NEAR_AI_API_KEY="..." ; npm --workspace backend test
// The key is never printed. Only the resulting verdict and receipt summary show.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateDocument } from "../backend/src/evaluator.mjs";
import { REPO_DIR } from "../backend/src/config.mjs";
import { buildLiveReceipt } from "../backend/src/receipt.mjs";
import { verifyReceiptOffline } from "../backend/src/receipt-verify.mjs";
import { randomSalt } from "../backend/src/commitment.mjs";
import { MAX_TOKENS } from "../backend/src/config.mjs";
import { makeLiveInputs, impostorEd25519Keys } from "./helpers.mjs";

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

test("the live receipt already on BSC testnet still verifies: genuine signer pinned, forged signer MISMATCH", async () => {
  const livePath = join(REPO_DIR, "backend", "data", "live-smoke-receipt.json");
  if (!existsSync(livePath)) return; // gitignored working copy: absent in a fresh clone
  const live = JSON.parse(readFileSync(livePath, "utf8"));
  const offline = verifyReceiptOffline(live);
  assert.equal(offline.verified, true, JSON.stringify(offline.checks.filter((c) => !c.ok)));
  assert.equal(offline.checks.find((c) => c.id === "signer_official").ok, true);
  assert.equal(offline.checks.find((c) => c.id === "signature_valid").ok, true);

  // Forged receipt: attacker's own key, self-consistent signature and commitment.
  const { result } = makeLiveInputs();
  const forged = buildLiveReceipt({ evaluation: { grade: live.grade, reason: live.reason, redacted: false }, completion: { id: "chatcmpl-forged", choices: [{ message: { content: "{}" } }] }, verification: result, documentText: "forged document", salt: randomSalt(), createdAt: new Date().toISOString() });
  const forgedOut = verifyReceiptOffline(forged);
  assert.equal(forgedOut.verified, false);
  assert.equal(forgedOut.checks.find((c) => c.id === "signer_official").ok, false);
  assert.equal(forgedOut.checks.find((c) => c.id === "signature_valid").ok, true);
});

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
  assert.equal(r.signingAddress, "5a0210f2442c79355784f9de021985429561da5bacc3a4424b01ac52b7e0caff");
  assert.ok(r.usage && Number(r.usage.prompt_tokens) > 0 && Number(r.usage.completion_tokens) > 0, "usage recorded");
  assert.ok(typeof r.costEstimateUsd === "number" && r.costEstimateUsd >= 0, "cost estimate recorded");
  assert.notEqual(out.finishReason, "length", "JSON answer must not be cut off by max_tokens");
  const offline = verifyReceiptOffline(r);
  assert.equal(offline.verified, true, JSON.stringify(offline.checks.filter((c) => !c.ok)));
  assert.equal(offline.checks.find((c) => c.id === "signature_valid").ok, true);
  // The live signer must be on the production pinned allowlist, not a test override.
  assert.equal(offline.checks.find((c) => c.id === "signer_official").ok, true);
  // An impostor using the official address string but its own key must fail signature_valid.
  const { result: fakeResult } = makeLiveInputs({ keys: impostorEd25519Keys() });
  const fake = buildLiveReceipt({ evaluation: { grade: "A", reason: "Forged reason text.", redacted: false }, completion: { id: "chatcmpl-forged", choices: [{ message: { content: "{}" } }] }, verification: fakeResult, documentText: DOC, salt: randomSalt(), createdAt: new Date().toISOString() });
  assert.equal(fake.signingAddress, r.signingAddress, "impostor claims the official address");
  const fakeOut = verifyReceiptOffline(fake);
  assert.equal(fakeOut.verified, false);
  assert.equal(fakeOut.checks.find((c) => c.id === "signer_official").ok, true);
  assert.equal(fakeOut.checks.find((c) => c.id === "signature_valid").ok, false);
  // A tampered reason must break the commitment (scheme sv2 binds the reason).
  const tampered = verifyReceiptOffline({ ...r, reason: "Tampered reason text." });
  assert.equal(tampered.verified, false);
  assert.equal(tampered.checks.find((c) => c.id === "commitment_recomputed").ok, false);
  console.log(`LIVE result: grade=${r.grade} signatureKind=${r.signatureKind} algo=${r.signingAlgo} completion=${r.completionId}`);
});
