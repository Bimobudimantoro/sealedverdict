import test from "node:test";
import assert from "node:assert/strict";
import {
  sha256Hex,
  computeCommitment,
  parseSignedText,
  randomSalt,
  assertBytes32,
  COMMITMENT_TYPES,
} from "../backend/src/commitment.mjs";

const base = () => ({
  documentHash: sha256Hex("salary slip 15000000"),
  grade: "B",
  modelId: "z-ai/glm-5.3-flash",
  completionId: "chatcmpl-123",
  responseHash: "0x" + "ab".repeat(32),
  signatureKind: "provider_tee",
  signingAddress: "0x" + "12".repeat(32),
  signingAlgo: "ed25519",
  salt: "0x" + "34".repeat(32),
});

test("sha256Hex matches known vector for 'abc'", () => {
  assert.equal(sha256Hex("abc"), "0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("commitment is deterministic 32-byte hash", () => {
  const a = computeCommitment(base());
  const b = computeCommitment(base());
  assert.match(a, /^0x[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.equal(COMMITMENT_TYPES.length, 9);
});

test("commitment changes when any bound field changes", () => {
  const a = computeCommitment(base());
  const variants = [
    { documentHash: sha256Hex("other") },
    { grade: "A" },
    { modelId: "other/model" },
    { completionId: "chatcmpl-124" },
    { responseHash: "0x" + "cd".repeat(32) },
    { signatureKind: "gateway" },
    { signingAddress: "0x" + "56".repeat(32) },
    { signingAlgo: "ecdsa" },
    { salt: "0x" + "78".repeat(32) },
  ];
  for (const patch of variants) {
    assert.notEqual(computeCommitment({ ...base(), ...patch }), a, JSON.stringify(Object.keys(patch)));
  }
});

test("scheme sv2 binds the reason; legacy sv1 receipts still verify unchanged", () => {
  const v2 = computeCommitment({ ...base(), scheme: "sv2", reason: "Original reason." });
  assert.notEqual(v2, computeCommitment(base()), "sv1 and sv2 commitments differ");
  assert.equal(v2, computeCommitment({ ...base(), scheme: "sv2", reason: "Original reason." }));
  assert.notEqual(v2, computeCommitment({ ...base(), scheme: "sv2", reason: "Tampered reason." }));
  assert.equal(computeCommitment({ ...base(), scheme: "sv1", reason: "x" }), computeCommitment(base()));
});

test("commitment rejects malformed hashes", () => {
  assert.throws(() => computeCommitment({ ...base(), documentHash: "0x1234" }), /documentHash/);
  assert.throws(() => assertBytes32("salt", "zz"));
  assert.throws(() => computeCommitment({ ...base(), salt: "" }), /salt/);
});

test("randomSalt returns distinct 32-byte hex values", () => {
  const s1 = randomSalt();
  const s2 = randomSalt();
  assert.match(s1, /^0x[0-9a-f]{64}$/);
  assert.notEqual(s1, s2);
});

test("parseSignedText accepts provider_tee payload", () => {
  const req = "0x" + "11".repeat(32);
  const res = "0x" + "22".repeat(32);
  const parsed = parseSignedText(`z-ai/glm-5.3-flash:${req}:${res}`, "provider_tee");
  assert.deepEqual(parsed, { modelId: "z-ai/glm-5.3-flash", requestHash: req, responseHash: res });
});

test("parseSignedText accepts real NEAR bare-hex payloads without 0x prefix", () => {
  const req = "11".repeat(32);
  const res = "22".repeat(32);
  assert.deepEqual(parseSignedText(`z-ai/glm-5.3-flash:${req}:${res}`, "provider_tee"), {
    modelId: "z-ai/glm-5.3-flash",
    requestHash: "0x" + req,
    responseHash: "0x" + res,
  });
  assert.deepEqual(parseSignedText(`${req}:${res}`, "gateway"), {
    modelId: null,
    requestHash: "0x" + req,
    responseHash: "0x" + res,
  });
});

test("parseSignedText accepts gateway payload and rejects bad shapes", () => {
  const req = "0x" + "11".repeat(32);
  const res = "0x" + "22".repeat(32);
  assert.deepEqual(parseSignedText(`${req}:${res}`, "gateway"), { modelId: null, requestHash: req, responseHash: res });
  assert.equal(parseSignedText(`${req}:${res}`, "provider_tee"), null);
  assert.equal(parseSignedText(`z-ai/glm-5.3-flash:${req}:${res}`, "gateway"), null);
  assert.equal(parseSignedText("MOCK:abc:no-tee-signature", "mock"), null);
  assert.equal(parseSignedText(null, "gateway"), null);
});
