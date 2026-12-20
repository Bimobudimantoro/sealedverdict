import test from "node:test";
import assert from "node:assert/strict";
import { MODEL_ID } from "../backend/src/config.mjs";
import { sha256Hex, randomSalt } from "../backend/src/commitment.mjs";
import { buildLiveReceipt, buildMockReceipt, normalizeSdkVerification } from "../backend/src/receipt.mjs";
import { verifyReceiptOffline, isValidEd25519Signature, isValidEcdsaSignature } from "../backend/src/receipt-verify.mjs";
import { isOfficialSigner, PINNED_SIGNERS } from "../backend/src/pinned-signers.mjs";
import { DOC, EVAL, COMPLETION, RES, makeLiveInputs, OFFICIAL_MODEL_SIGNER, impostorEd25519Keys, ed25519Keys } from "./helpers.mjs";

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

// Pinned signer allowlist used by most unit tests: the official provider_tee
// ed25519 signer with TEST-ONLY keys (the real NEAR key is not available here).
function testPinned(r) {
  return [{ model: r.model, signatureKind: r.signatureKind, signingAlgo: r.signingAlgo, signingAddress: r.signingAddress }];
}

function verifyTestReceipt(r, opts = {}) {
  return verifyReceiptOffline(r, { ...opts, pinnedSigners: testPinned(r) });
}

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
  const out = verifyTestReceipt(r);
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
  const out = verifyTestReceipt(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
  assert.equal(check(out, "signature_valid").ok, true);
});

test("live provider_tee ecdsa receipt verifies offline", () => {
  const r = liveReceipt({ algo: "ecdsa" });
  assert.equal(r.signingAlgo, "ecdsa");
  const out = verifyTestReceipt(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
});

test("gateway receipt builds and verifies offline", () => {
  const r = liveReceipt({ kind: "gateway" });
  assert.equal(r.signatureKind, "gateway");
  const out = verifyTestReceipt(r);
  assert.equal(out.verified, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
});

test("tampered grade fails commitment recompute", () => {
  const r = liveReceipt();
  r.grade = "A";
  const out = verifyTestReceipt(r);
  assert.equal(out.verified, false);
  assert.equal(check(out, "commitment_recomputed").ok, false);
  assert.equal(check(out, "signature_valid").ok, true);
});

test("tampered signedText fails signature check", () => {
  const r = liveReceipt();
  r.signedText = r.signedText.replace(RES, "0x" + "cc".repeat(32));
  const out = verifyTestReceipt(r);
  assert.equal(out.verified, false);
  assert.equal(check(out, "signature_valid").ok, false);
  assert.equal(check(out, "response_hash_matches").ok, false);
});

test("wrong signer address fails signature check", () => {
  const r = liveReceipt();
  r.signingAddress = "00".repeat(32);
  // Commitment also binds the signer, so recompute it to isolate the signature check.
  r.commitment = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: makeLiveInputs().result, documentText: DOC, salt: r.salt, createdAt: NOW }).commitment;
  const out = verifyTestReceipt(r);
  assert.equal(check(out, "signature_valid").ok, false);
  assert.equal(out.verified, false);
});

test("provider_tee signed text must bind canonical model id", () => {
  const r = liveReceipt();
  const otherText = `other/model:${r.signedText.split(":")[1]}:${RES}`;
  r.signedText = otherText;
  r.signature = makeLiveInputs().keys.sign(otherText);
  const out = verifyTestReceipt(r);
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
  const out = verifyTestReceipt(r);
  assert.equal(out.verified, false);
  assert.equal(out.mode, "mock");
  assert.equal(check(out, "mode_live").ok, false);
  assert.equal(check(out, "signature_valid").ok, false);
  assert.equal(check(out, "commitment_recomputed").ok, true);
});

test("document hash check: correct document passes, changed document fails, absent doc skips", () => {
  const r = liveReceipt();
  assert.equal(check(verifyTestReceipt(r, { documentText: DOC }), "document_hash_matches").ok, true);
  const wrong = verifyTestReceipt(r, { documentText: DOC + " edited" });
  assert.equal(wrong.verified, false);
  assert.equal(check(wrong, "document_hash_matches").ok, false);
  assert.match(check(verifyTestReceipt(r), "document_hash_matches").detail, /SKIPPED/);
});

test("pinned allowlist contains only the official provider_tee ed25519 signer", () => {
  assert.equal(PINNED_SIGNERS.length, 1);
  const expected = PINNED_SIGNERS[0];
  assert.equal(expected.signingAlgo, "ed25519");
  assert.equal(expected.signatureKind, "provider_tee");
  assert.equal(expected.model, MODEL_ID);
  assert.equal(expected.signingAddress, OFFICIAL_MODEL_SIGNER);
  const base = { model: MODEL_ID, signatureKind: "provider_tee", signingAlgo: "ed25519", signingAddress: OFFICIAL_MODEL_SIGNER };
  assert.equal(isOfficialSigner(base), true);
  assert.equal(isOfficialSigner({ ...base, signingAddress: "0x" + OFFICIAL_MODEL_SIGNER }), true, "optional 0x tolerated");
  assert.equal(isOfficialSigner({ ...base, signingAddress: OFFICIAL_MODEL_SIGNER.toUpperCase() }), true);
  // Other real report keys are deliberately NOT accepted for provider_tee receipts.
  assert.equal(isOfficialSigner({ ...base, signingAlgo: "ecdsa", signingAddress: "0x3b753b4406613c5e70ae640508632b600424fa0c" }), false);
  assert.equal(isOfficialSigner({ ...base, signingAlgo: "ecdsa", signingAddress: "0xb98a789cdc4817275f5155593ba73ef2a957e779" }), false);
  assert.equal(isOfficialSigner({ ...base, signatureKind: "gateway", signingAddress: "40599fb284f43953bb356b09080fd803c960fc10285ad90eca462ca711ad4acb" }), false);
  assert.equal(isOfficialSigner({ ...base, signingAlgo: "ecdsa" }), false);
  assert.equal(isOfficialSigner({ ...base, signingAddress: "00".repeat(32) }), false);
  assert.equal(isOfficialSigner({ ...base, model: "other/model" }), false);
  assert.equal(isOfficialSigner({}), false);
  assert.equal(isOfficialSigner(null), false);
});

test("self-signed receipt from attacker's own key fails signer_official under the production allowlist", () => {
  const forged = liveReceipt(); // random attacker key, valid self-signature, coherent commitment
  // Sanity: the attacker's signature IS valid for the attacker's own key.
  assert.equal(isValidEd25519Signature(forged.signedText, forged.signature, forged.signingAddress), true);
  assert.equal(forged.signingAddress === OFFICIAL_MODEL_SIGNER, false);
  const out = verifyReceiptOffline(forged); // production pinned allowlist, no override
  assert.equal(out.verified, false);
  assert.equal(check(out, "signature_valid").ok, true, "self-signature is cryptographically consistent");
  assert.equal(check(out, "commitment_recomputed").ok, true);
  assert.equal(check(out, "signer_official").ok, false);
  assert.match(check(out, "signer_official").detail, /not in the pinned official signer allowlist|not in the pinned/);
});

test("impostor claiming the official address with its own key fails signature_valid", () => {
  const keys = impostorEd25519Keys(); // signingAddress = official, signature from attacker-controlled key
  const { result } = makeLiveInputs({ keys });
  const r = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: result, documentText: DOC, salt: randomSalt(), createdAt: NOW });
  assert.equal(r.signingAddress, OFFICIAL_MODEL_SIGNER);
  const out = verifyReceiptOffline(r);
  assert.equal(check(out, "signer_official").ok, true, "address is on the allowlist");
  assert.equal(check(out, "signature_valid").ok, false, "but the signature is not from the pinned key");
  assert.equal(out.verified, false);
});

test("unknown live signer or gateway-shaped receipt never satisfies the production allowlist", () => {
  const r = liveReceipt();
  const out = verifyReceiptOffline(r);
  assert.equal(out.verified, false);
  assert.equal(check(out, "signer_official").ok, false);
  const gw = liveReceipt({ kind: "gateway" });
  const out2 = verifyReceiptOffline(gw);
  assert.equal(out2.verified, false);
  assert.equal(check(out2, "signer_official").ok, false);
});

test("bad inputs do not throw", () => {
  assert.equal(verifyReceiptOffline(null).verified, false);
  assert.equal(verifyReceiptOffline({}).verified, false);
  assert.equal(isValidEcdsaSignature("a", "0x00", "0x00"), false);
  assert.equal(isValidEd25519Signature("a", "00", "00"), false);
  const r = liveReceipt();
  const out = verifyTestReceipt({ ...r, mode: "live", signatureKind: "weird" });
  assert.equal(out.verified, false);
});
