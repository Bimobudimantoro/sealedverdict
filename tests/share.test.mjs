import test from "node:test";
import assert from "node:assert/strict";
import { encodeReceiptFragment, decodeReceiptFragment, buildShareUrl } from "../backend/src/share.mjs";

const RECEIPT = {
  version: 1,
  mode: "live",
  grade: "C",
  model: "z-ai/glm-5.3-flash",
  commitment: "0x" + "ab".repeat(32),
  signedText: "z-ai/glm-5.3-flash:" + "11".repeat(32) + ":" + "22".repeat(32),
  reason: "Partial evidence.",
};

test("receipt fragment round-trips through base64url", () => {
  const frag = encodeReceiptFragment(RECEIPT);
  assert.match(frag, /^sv1\.[A-Za-z0-9_-]+$/);
  assert.ok(!frag.includes("+") && !frag.includes("/") && !frag.includes("="), "base64url alphabet only");
  assert.deepEqual(decodeReceiptFragment(frag), RECEIPT);
});

test("share URL puts the receipt in the fragment, never the query or path", () => {
  const url = buildShareUrl("https://demo.example/", RECEIPT);
  assert.ok(url.startsWith("https://demo.example/#/verify?r=sv1."));
  assert.ok(!url.includes("?" + "r=") || url.indexOf("#") < url.indexOf("?r="), "receipt stays after #");
  const fragment = url.slice(url.indexOf("#") + 1);
  assert.ok(fragment.startsWith("/verify?r=sv1."));
  assert.deepEqual(decodeReceiptFragment(url.slice(url.indexOf("?r=") + 3)), RECEIPT);
});

test("decode tolerates a leading # or / and r= prefix", () => {
  const frag = encodeReceiptFragment(RECEIPT);
  assert.deepEqual(decodeReceiptFragment("#" + frag), RECEIPT);
  assert.deepEqual(decodeReceiptFragment("/" + frag), RECEIPT);
  assert.deepEqual(decodeReceiptFragment("r=" + frag), RECEIPT);
  assert.deepEqual(decodeReceiptFragment("verify?r=" + frag), RECEIPT);
});

test("compactReceipt drops presentation fields and still verifies offline", async () => {
  const { compactReceipt } = await import("../backend/src/share.mjs");
  const { buildLiveReceipt } = await import("../backend/src/receipt.mjs");
  const { verifyReceiptOffline } = await import("../backend/src/receipt-verify.mjs");
  const { makeLiveInputs, EVAL, COMPLETION, DOC } = await import("./helpers.mjs");
  const full = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: makeLiveInputs().result, documentText: DOC, salt: "0x" + "5a".repeat(32), createdAt: "2026-12-21T00:00:00.000Z" });
  full.usage = { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 };
  full.attestation = { modelSigners: [] };
  full.limitations = ["x", "y"];
  const compact = compactReceipt(full);
  assert.equal(compact.usage, undefined);
  assert.equal(compact.attestation, undefined);
  assert.equal(compact.limitations, undefined);
  assert.equal(compact.commitment, full.commitment);
  assert.equal(compact.signature, full.signature);
  assert.ok(encodeReceiptFragment(compact).length < encodeReceiptFragment(full).length);
  const roundTripped = decodeReceiptFragment(encodeReceiptFragment(compact));
  const testPinned = [{ model: full.model, signatureKind: full.signatureKind, signingAlgo: full.signingAlgo, signingAddress: full.signingAddress }];
  const offline = verifyReceiptOffline(roundTripped, { pinnedSigners: testPinned });
  assert.equal(offline.verified, true, JSON.stringify(offline.checks.filter((c) => !c.ok)));
  const url = buildShareUrl("https://demo.example", full);
  assert.ok(url.includes("#/verify?r=sv1."));
  assert.ok(!url.slice(url.indexOf("?r=") + 3).includes("usage"), "usage not in link");
});

test("corrupt or unsupported links are rejected", () => {
  assert.throws(() => decodeReceiptFragment(""), /Empty/);
  assert.throws(() => decodeReceiptFragment("sv2.abc"), /Unsupported/);
  assert.throws(() => decodeReceiptFragment("sv1.not*base64"), /base64url/);
  assert.throws(() => decodeReceiptFragment("sv1." + Buffer.from("not json").toString("base64url")), /JSON/);
  assert.throws(() => decodeReceiptFragment("sv1." + Buffer.from("[1,2]").toString("base64url")), /receipt object/);
  assert.throws(() => encodeReceiptFragment(null), /object/);
  assert.throws(() => encodeReceiptFragment([]), /object/);
});
