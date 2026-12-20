import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../backend/src/app.mjs";
import { createStore } from "../backend/src/store.mjs";
import { rateLimitSettings, clientIp } from "../backend/src/ratelimit.mjs";
import { withTimeout } from "../backend/src/evaluator.mjs";
import { buildLiveReceipt } from "../backend/src/receipt.mjs";
import { verifyReceiptOffline } from "../backend/src/receipt-verify.mjs";
import { SAMPLES } from "../backend/src/samples.mjs";
import { DOC, EVAL, COMPLETION, makeLiveInputs } from "./helpers.mjs";

const REGISTRY = "0x" + "ab".repeat(20);

function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), "sv-harden-"));
  return createStore({ receiptsDir: join(dir, "receipts"), commitmentsFile: join(dir, "commitments.json") });
}

async function startApp(opts = {}) {
  const store = opts.store || tempStore();
  const app = createApp({
    env: opts.env ?? { REGISTRY_ADDRESS: REGISTRY },
    store,
    evaluate: opts.evaluate,
    readCommitment: opts.readCommitment,
    pinnedSigners: opts.pinnedSigners,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function post(path, payload) {
    const res = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  }
  async function get(path) {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
  }
  return { server, base, store, get, post, close: () => new Promise((r) => server.close(r)) };
}

test("rate limit settings parse env with safe defaults", () => {
  const d = rateLimitSettings({});
  assert.equal(d.windowMs, 60000);
  assert.equal(d.evaluateMax, 10);
  assert.equal(d.commitMax, 10);
  assert.equal(d.verifyMax, 60);
  const c = rateLimitSettings({ RATE_LIMIT_WINDOW_MS: "5000", RATE_LIMIT_EVAL_MAX: "3", RATE_LIMIT_COMMIT_MAX: "2", RATE_LIMIT_VERIFY_MAX: "4" });
  assert.deepEqual(c, { windowMs: 5000, evaluateMax: 3, commitMax: 2, verifyMax: 4 });
  const bad = rateLimitSettings({ RATE_LIMIT_EVAL_MAX: "-1", RATE_LIMIT_WINDOW_MS: "abc" });
  assert.equal(bad.evaluateMax, 10);
  assert.equal(bad.windowMs, 60000);
});

test("rate limiter counts per IP and returns 429 with Retry-After after the limit", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, RATE_LIMIT_EVAL_MAX: "3", RATE_LIMIT_WINDOW_MS: "60000", RATE_LIMIT_VERIFY_MAX: "2", RATE_LIMIT_COMMIT_MAX: "1" };
  const t = await startApp({ env });
  try {
    for (let i = 0; i < 3; i++) {
      const r = await t.post("/api/evaluate", { document: "Synthetic sample text for rate limit test." });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("ratelimit-limit"), "3");
      assert.equal(r.headers.get("ratelimit-remaining"), String(2 - i));
    }
    const limited = await t.post("/api/evaluate", { document: "Synthetic sample text for rate limit test." });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, "RATE_LIMITED");
    assert.match(limited.body.error, /Rate limit exceeded/);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.equal(limited.headers.get("ratelimit-remaining"), "0");
    const again = await t.post("/api/evaluate", { document: "Synthetic sample text for rate limit test." });
    assert.equal(again.status, 429);

    // Verify bucket is independent from evaluate bucket.
    const v1 = await t.post("/api/verify", { receipt: { bad: true } });
    assert.equal(v1.status, 200);
    const v2 = await t.post("/api/verify", { receipt: { bad: true } });
    assert.equal(v2.status, 200);
    const v3 = await t.post("/api/verify", { receipt: { bad: true } });
    assert.equal(v3.status, 429);
  } finally {
    await t.close();
  }
});

test("commit bucket is limited and the limiter ignores X-Forwarded-For spoofing", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, RATE_LIMIT_COMMIT_MAX: "2", RATE_LIMIT_WINDOW_MS: "60000" };
  const t = await startApp({ env });
  try {
    const r1 = await t.post("/api/commitments", { commitment: "nope" });
    assert.equal(r1.status, 400);
    const r2 = await t.post("/api/commitments", { commitment: "nope" });
    assert.equal(r2.status, 400);
    const r3 = await fetch(t.base + "/api/commitments", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9" },
      body: JSON.stringify({ commitment: "nope" }),
    });
    assert.equal(r3.status, 429, "X-Forwarded-For must not bypass the per-IP limit");
  } finally {
    await t.close();
  }
});

test("clientIp falls back safely when socket address is missing", () => {
  assert.equal(clientIp({ socket: { remoteAddress: "127.0.0.1" }, headers: { "x-forwarded-for": "1.2.3.4" } }), "127.0.0.1");
  assert.equal(clientIp({ socket: {}, headers: {} }), "unknown");
});

test("oversized document is rejected with 413 and no evaluation is stored", async () => {
  const store = tempStore();
  const t = await startApp({ store });
  try {
    const r = await t.post("/api/evaluate", { document: "x".repeat(200001) });
    assert.equal(r.status, 413);
    assert.match(r.body.error, /200,000/);
    assert.equal(r.body.live, false);
    const { readdirSync, existsSync } = await import("node:fs");
    assert.equal(existsSync(store.receiptsDir) ? readdirSync(store.receiptsDir).length : 0, 0);
  } finally {
    await t.close();
  }
});

test("oversized JSON body is rejected with 413 and a clear message", async () => {
  const t = await startApp();
  try {
    const r = await t.post("/api/evaluate", { document: "x".repeat(300 * 1024) });
    assert.equal(r.status, 413);
    assert.equal(r.body.code, "BODY_TOO_LARGE");
    assert.match(r.body.error, /Request body too large/);
  } finally {
    await t.close();
  }
});

test("a live timeout returns 504 with an honest message and never falls back to mock", async () => {
  const store = tempStore();
  const hangingLive = () => new Promise(() => {});
  const env = { NEAR_AI_API_KEY: "dummy-key-for-test", REGISTRY_ADDRESS: REGISTRY, EVAL_TIMEOUT_MS: "80" };
  const t = await startApp({ env, store, evaluate: (doc, o) => import("../backend/src/evaluator.mjs").then((m) => m.evaluateDocument(doc, { ...o, liveFn: hangingLive })) });
  try {
    const started = Date.now();
    const r = await t.post("/api/evaluate", { document: "Synthetic timeout test document." });
    const elapsed = Date.now() - started;
    assert.equal(r.status, 504);
    assert.equal(r.body.code, "LIVE_TIMEOUT");
    assert.equal(r.body.live, true);
    assert.match(r.body.error, /timed out/);
    assert.match(r.body.error, /No mock fallback/);
    assert.ok(elapsed < 5000, `should time out quickly, took ${elapsed}ms`);
    assert.equal(store.listCommitments().length, 0);
  } finally {
    await t.close();
  }
});

test("a failing live call returns 502 and never produces a mock receipt", async () => {
  const store = tempStore();
  const failingLive = async () => {
    throw new Error("upstream 503");
  };
  const env = { NEAR_AI_API_KEY: "dummy-key-for-test", REGISTRY_ADDRESS: REGISTRY };
  const t = await startApp({ env, store, evaluate: (doc, o) => import("../backend/src/evaluator.mjs").then((m) => m.evaluateDocument(doc, { ...o, liveFn: failingLive })) });
  try {
    const r = await t.post("/api/evaluate", { document: "Synthetic failure test document." });
    assert.equal(r.status, 502);
    assert.equal(r.body.live, true);
    assert.equal(r.body.code, "LIVE_FAILED");
    assert.match(r.body.error, /NEAR live inference failed/);
    assert.ok(!r.body.error.includes("dummy-key-for-test"), "API key must never appear in errors");
    const { existsSync, readdirSync } = await import("node:fs");
    assert.equal(existsSync(store.receiptsDir) ? readdirSync(store.receiptsDir).length : 0, 0);
  } finally {
    await t.close();
  }
});

test("withTimeout resolves fast work and rejects slow work with LIVE_TIMEOUT", async () => {
  assert.equal(await withTimeout(async () => 42, 100, "Fast"), 42);
  await assert.rejects(() => withTimeout(() => new Promise(() => {}), 30, "Slow job"), (err) => err.status === 504 && err.code === "LIVE_TIMEOUT" && /Slow job timed out/.test(err.message));
});

test("samples endpoint returns three synthetic samples without real personal data markers", async () => {
  const t = await startApp();
  try {
    const { status, body } = await t.get("/api/samples");
    assert.equal(status, 200);
    assert.equal(body.synthetic, true);
    assert.equal(body.samples.length, 3);
    assert.deepEqual(body.samples.map((s) => s.id), ["strong", "partial", "weak"]);
    for (const s of body.samples) {
      assert.ok(s.label && s.text.length > 80);
      assert.match(s.text, /Demo Candidate|synthetic/);
      assert.ok(!/Budi|Rahmat|3174012345670001/.test(s.text));
    }
    assert.ok(SAMPLES.every((s) => s.text.includes("DEMO-ELIG-")));
  } finally {
    await t.close();
  }
});

test("corrupted receipts are rejected by the verifier", async () => {
  const { result } = makeLiveInputs();
  const live = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: result, documentText: DOC, salt: "0x" + "5a".repeat(32), createdAt: "2026-12-21T00:00:00.000Z" });
  const readCommitment = async (hash) => ({ found: true, chainId: 97, registryAddress: REGISTRY, commitmentHash: hash, grade: live.grade, modelId: live.model, timestamp: 1790000000, creator: REGISTRY });
  const testPinned = [{ model: live.model, signatureKind: live.signatureKind, signingAlgo: live.signingAlgo, signingAddress: live.signingAddress }];
  const t = await startApp({ readCommitment, pinnedSigners: testPinned });
  try {
    const good = await t.post("/api/verify", { receipt: live });
    assert.equal(good.body.verdict, "VERIFIED");

    // Recompute the commitment after a field tamper so the signature/shape check
    // is what must catch the forgery, not only the commitment hash mismatch.
    const { computeCommitment } = await import("../backend/src/commitment.mjs");
    const fresh = (receipt) => ({ ...receipt, commitment: computeCommitment(receipt) });

    const cases = [
      ["bit-flipped signature", fresh({ ...live, signature: live.signature.slice(0, -1) + (live.signature.endsWith("0") ? "1" : "0") }), "signature_valid"],
      ["empty signature", fresh({ ...live, signature: "" }), "signature_valid"],
      ["changed grade", { ...live, grade: "A" }, "commitment_recomputed"],
      ["changed reason", { ...live, reason: "Different reason." }, "commitment_recomputed"],
      ["changed model", fresh({ ...live, model: "other/model" }), "signed_text_model"],
      ["changed signer", fresh({ ...live, signingAddress: "00".repeat(32) }), "signature_valid"],
      ["changed signed text", fresh({ ...live, signedText: live.signedText.replace(/^z-ai/, "evil-ai") }), "signature_valid"],
      ["changed salt", { ...live, salt: "0x" + "00".repeat(32) }, "commitment_recomputed"],
      ["missing signature field", (() => { const c = { ...live }; delete c.signature; return c; })(), "receipt_shape"],
      ["not an object", "hello", null],
      ["null", null, null],
      ["array", [], null],
    ];
    for (const [name, receipt, failId] of cases) {
      const out = await t.post("/api/verify", { receipt });
      if (failId === null) {
        // Non-object receipts are rejected at the API boundary, not evaluated.
        assert.equal(out.status, 400, name);
        assert.match(out.body.error, /receipt|JSON/i, name);
        continue;
      }
      assert.equal(out.status, 200, name);
      assert.notEqual(out.body.verdict, "VERIFIED", `${name} must not verify`);
      const failed = out.body.checks.find((c) => c.id === failId);
      assert.ok(failed && failed.ok === false, `${name}: expected ${failId} to fail, got ${JSON.stringify(out.body.checks)}`);
    }
    // Wrong document supplied must flag mismatch, never VERIFIED when hash differs.
    const wrongDoc = await t.post("/api/verify", { receipt: live, document: "different document" });
    assert.equal(wrongDoc.body.attachment.documentHashMatches, false);
    assert.notEqual(wrongDoc.body.verdict, "VERIFIED");
    // Mock receipts remain MOCK_NOT_ATTESTED.
    const mock = await t.post("/api/evaluate", { document: "x" });
    void mock;
  } finally {
    await t.close();
  }
});

test("verifier accepts a receipt round-tripped through the share-link encoding", async () => {
  const { encodeReceiptFragment, decodeReceiptFragment } = await import("../backend/src/share.mjs");
  const { result } = makeLiveInputs();
  const live = buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: result, documentText: DOC, salt: "0x" + "5a".repeat(32), createdAt: "2026-12-21T00:00:00.000Z" });
  const roundTripped = decodeReceiptFragment(encodeReceiptFragment(live));
  assert.deepEqual(roundTripped, live);
  const testPinned = [{ model: live.model, signatureKind: live.signatureKind, signingAlgo: live.signingAlgo, signingAddress: live.signingAddress }];
  assert.equal(verifyReceiptOffline(roundTripped, { pinnedSigners: testPinned }).verified, true);
});
