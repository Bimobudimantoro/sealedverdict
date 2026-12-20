// Live smoke test for NEAR AI Private Inference. Run from repo root:
//   $env:NEAR_AI_API_KEY="..." ; node backend/scripts/live-smoke.mjs
// Without a key it prints PENDING and exits 2. The key is never printed.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateDocument } from "../src/evaluator.mjs";
import { verifyReceiptOffline } from "../src/receipt-verify.mjs";
import { getNearApiKey, MODEL_ID, DATA_DIR, MAX_TOKENS } from "../src/config.mjs";

if (!getNearApiKey()) {
  console.log("PENDING: NEAR_AI_API_KEY not set. Live TEE test not run.");
  process.exit(2);
}

const DOC = [
  "EMPLOYMENT AND INCOME STATEMENT",
  "Applicant: Rahmat Hidayat",
  "Monthly base salary: Rp 15.000.000",
  "Employment type: permanent, 3 years tenure",
  "Reference ID: 3174012345670001",
].join("\n");

console.log(`Calling ${MODEL_ID} through NEAR AI Cloud with E2EE (max_tokens=${MAX_TOKENS})...`);
const out = await evaluateDocument(DOC, { env: process.env });
const r = out.receipt;
const offline = verifyReceiptOffline(r);
mkdirSync(DATA_DIR, { recursive: true });
const saved = join(DATA_DIR, "live-smoke-receipt.json");
writeFileSync(saved, JSON.stringify(r, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      mode: out.mode,
      grade: r.grade,
      reason: r.reason,
      redactionApplied: r.redactionApplied,
      finishReason: out.finishReason,
      usage: r.usage,
      costEstimateUsd: r.costEstimateUsd,
      completionId: r.completionId,
      model: r.model,
      signatureKind: r.signatureKind,
      signingAlgo: r.signingAlgo,
      signingAddress: r.signingAddress,
      signedText: r.signedText,
      signature: r.signature,
      responseHash: r.responseHash,
      requestHash: r.requestHash,
      commitment: r.commitment,
      attestation: r.attestation,
      offlineVerified: offline.verified,
      failedChecks: offline.checks.filter((c) => !c.ok),
      receiptSavedTo: saved,
    },
    null,
    2,
  ),
);
console.log("Remember: backend/data/live-smoke-receipt.json is a private working copy. Do not commit it.");
if (!offline.verified) process.exit(1);
if (r.signatureKind !== "provider_tee") console.log("NOTE: signatureKind is not provider_tee; strongest proof is provider_tee.");
