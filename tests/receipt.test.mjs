import test from "node:test";
import assert from "node:assert/strict";
import { MODEL_ID } from "../backend/src/config.mjs";
import { sha256Hex, randomSalt } from "../backend/src/commitment.mjs";
import { buildLiveReceipt, buildMockReceipt, normalizeSdkVerification } from "../backend/src/receipt.mjs";
import { verifyReceiptOffline, isValidEd25519Signature, isValidEcdsaSignature } from "../backend/src/receipt-verify.mjs";
import { DOC, EVAL, COMPLETION, RES, makeLiveInputs } from "./helpers.mjs";

const NOW = "2026-12-20T00:00:00.000Z";

function liveReceipt(opts = {}) {
  const { result } = makeLiveInputs(opts);
  return buildLiveReceipt({
    evaluation: EVAL,
    completion: COMPLETION,
    verification: result,
    documentText: DOC,
    salt: randomSalt(),
    createdAt: NOW,
  });
}

const check = (out, id) => out.checks.find((c) => c.id === id);

test("normalizeSdkVerification flattens SDK v0.5.0 result shape", () => {
  const { result } = makeLiveInputs();
  const v = normalizeSdkVerification(result);
  assert.equal(v.completionId, COMPLETION.id);
  assert.equal(v.signatureKind, "provider_tee");
  assert.equal(v.signingAlgo, "ed25519");
  assert.equal(v.signedText, result.signature.signedText);
  assert.equal(v.signature, result.signature.signature);
  assert.equal(v.attestation.modelSigners.length, 1);
  assert.equal(v.attestation.gatewaySigner, null);
});

test("bare-hex signedText (real NEAR format) builds a receipt that verifies offline", () => {
  const { result } = makeLiveInputs({ bare: true });
  const r = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: result, documentText: DOC, salt: randomSalt(), createdAt: NOW });
  assert.ok(!r.signedText.includes("0x"), "signed text stays as received, bare hex");
  assert.equal(r.responseHash, RES);
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
});

test("normalizeSdkVerification records gateway signer for gateway receipts", () => {
  const { result } = makeLiveInputs({ kind: "gateway" });
  const v = normalizeSdkVerification(result);
  assert.equal(v.signatureKind, "gateway");
  assert.equal(v.attestation.gatewaySigner.signingAlgo, "ed25519");
  assert.equal(v.attestation.gatewaySigner.signingAddress, result.signature.signer.signingAddress);
});

test("live provider_tee ed25519 receipt builds and verifies offline", () => {
  const r = liveReceipt();
  assert.equal(r.mode, "live");
  assert.equal(r.model, MODEL_ID);
  assert.equal(r.completionId, "chatcmpl-test-1");
  assert.equal(r.signatureKind, "provider_tee");
  assert.equal(r.signingAlgo, "ed25519");
  assert.equal(r.responseHash, RES);
  assert.equal(r.documentHash, sha256Hex(DOC));
  assert.equal(r.grade, "B");
  assert.ok(!JSON.stringify(r).includes("15.000.000"), "receipt must not contain document amounts");
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
  assert.equal(check(out, "signature_valid").ok, true);
});

test("live provider_tee ecdsa receipt verifies offline", () => {
  const r = liveReceipt({ algo: "ecdsa" });
  assert.equal(r.signingAlgo, "ecdsa");
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
});

test("gateway receipt builds and verifies offline", () => {
  const r = liveReceipt({ kind: "gateway" });
  assert.equal(r.signatureKind, "gateway");
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
});

test("tampered grade fails commitment recompute", () => {
  const r = liveReceipt();
  r.grade = "A";
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, false);
  assert.equal(check(out, "commitment_recomputed").ok, false);
  assert.equal(check(out, "signature_valid").ok, true);
});

test("tampered signedText fails signature check", () => {
  const r = liveReceipt();
  r.signedText = r.signedText.replace(RES, "0x" + "cc".repeat(32));
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, false);
  assert.equal(check(out, "signature_valid").ok, false);
  assert.equal(check(out, "response_hash_matches").ok, false);
});

test("wrong signer address fails signature check", () => {
  const r = liveReceipt();
  r.signingAddress = "00".repeat(32);
  // Commitment also binds the signer, so recompute it to isolate the signature check.
  r.commitment = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: makeLiveInputs().result, documentText: DOC, salt: r.salt, createdAt: NOW }).commitment;
  const out = verifyReceiptOffline(r);
  assert.equal(check(out, "signature_valid").ok, false);
  assert.equal(out.verified, false);
});

test("provider_tee signed text must bind canonical model id", () => {
  const r = liveReceipt();
  const otherText = `other/model:${r.signedText.split(":")[1]}:${RES}`;
  r.signedText = otherText;
  r.signature = makeLiveInputs().keys.sign(otherText);
  const out = verifyReceiptOffline(r);
  assert.equal(check(out, "signed_text_model").ok, false);
  assert.equal(out.verified, false);
});

test("mock receipt is always rejected as not attested", () => {
  const r = buildMockReceipt({
    evaluation: EVAL,
    completionId: "mock-1234",
    content: '{"grade":"B","reason":"x"}',
    documentText: DOC,
    salt: randomSalt(),
    createdAt: NOW,
  });
  assert.equal(r.mode, "mock");
  assert.equal(r.signatureKind, "mock");
  assert.equal(r.signature, "");
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, false);
  assert.equal(out.mode, "mock");
  assert.equal(check(out, "mode_live").ok, false);
  assert.equal(check(out, "signature_valid").ok, false);
  assert.equal(check(out, "commitment_recomputed").ok, true);
});

test("document hash check: correct document passes, changed document fails, absent doc skips", () => {
  const r = liveReceipt();
  assert.equal(check(verifyReceiptOffline(r, { documentText: DOC }), "document_hash_matches").ok, true);
  const wrong = verifyReceiptOffline(r, { documentText: DOC + " edited" });
  assert.equal(wrong.verified, false);
  assert.equal(check(wrong, "document_hash_matches").ok, false);
  assert.match(check(verifyReceiptOffline(r), "document_hash_matches").detail, /SKIPPED/);
});

test("bad inputs do not throw", () => {
  assert.equal(verifyReceiptOffline(null).verified, false);
  assert.equal(verifyReceiptOffline({}).verified, false);
  assert.equal(isValidEcdsaSignature("a", "0x00", "0x00"), false);
  assert.equal(isValidEd25519Signature("a", "00", "00"), false);
  const r = liveReceipt();
  const out = verifyReceiptOffline({ ...r, mode: "live", signatureKind: "weird" });
  assert.equal(out.verified, false);
});
