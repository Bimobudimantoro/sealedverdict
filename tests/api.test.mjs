import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../backend/src/app.mjs";
import { createStore } from "../backend/src/store.mjs";
import { buildLiveReceipt } from "../backend/src/receipt.mjs";
import { MODEL_ID } from "../backend/src/config.mjs";
import { DOC, EVAL, COMPLETION, makeLiveInputs } from "./helpers.mjs";

const REGISTRY = "0x" + "ab".repeat(20);
const DOC_TEXT = "Slip gaji\nNama: Budi Santoso\nGaji pokok: Rp 15.000.000\nNIK: 3174012345670001";

function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), "sv-test-"));
  return createStore({ receiptsDir: join(dir, "receipts"), commitmentsFile: join(dir, "commitments.json") });
}

async function startApp(opts = {}) {
  const store = opts.store || tempStore();
  const app = createApp({ env: opts.env ?? { REGISTRY_ADDRESS: REGISTRY }, store, evaluate: opts.evaluate, readCommitment: opts.readCommitment });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function get(path) {
    const res = await fetch(base + path);
    const type = res.headers.get("content-type") || "";
    return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
  }
  async function post(path, payload) {
    const res = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: res.status, body: await res.json() };
  }
  return { server, base, store, get, post, close: () => new Promise((r) => server.close(r)) };
}

test("GET /api/health reports mock mode when no API key is configured", async () => {
  const t = await startApp({ env: { REGISTRY_ADDRESS: REGISTRY } });
  try {
    const { status, body } = await t.get("/api/health");
    assert.equal(status, 200);
    assert.equal(body.mode, "mock");
    assert.equal(body.model, MODEL_ID);
    assert.equal(body.livePending, true);
    assert.equal(body.chain.chainId, 97);
    assert.equal(body.chain.relayerConfigured, false);
  } finally {
    await t.close();
  }
});

test("GET /api/health reports live mode when NEAR_AI_API_KEY is present", async () => {
  const t = await startApp({ env: { NEAR_AI_API_KEY: "dummy-not-used-in-this-test", REGISTRY_ADDRESS: REGISTRY } });
  try {
    const { status, body } = await t.get("/api/health");
    assert.equal(status, 200);
    assert.equal(body.mode, "live");
    assert.equal(body.livePending, false);
    assert.ok(!JSON.stringify(body).includes("dummy-not-used-in-this-test"));
  } finally {
    await t.close();
  }
});

test("POST /api/evaluate in mock mode labels MOCK, keeps doc off disk, returns commitment", async () => {
  const t = await startApp();
  try {
    const { status, body } = await t.post("/api/evaluate", { document: DOC_TEXT });
    assert.equal(status, 200);
    assert.equal(body.mode, "mock");
    assert.equal(body.live, false);
    const r = body.receipt;
    assert.equal(r.mode, "mock");
    assert.equal(r.signatureKind, "mock");
    assert.equal(r.model, MODEL_ID);
    assert.ok(["A", "B", "C", "D"].includes(r.grade));
    assert.equal(/\d/.test(r.reason), false);
    assert.match(r.commitment, /^0x[0-9a-f]{64}$/);
    assert.equal(body.commitment, r.commitment);
    assert.equal(body.chain.tx.to, REGISTRY);
    assert.equal(body.chain.tx.chainId, 97);
    assert.ok(!JSON.stringify(body).includes("Budi"), "response must not echo document");
    assert.ok(!JSON.stringify(body).includes("15.000.000"), "response must not echo amount");

    const files = readdirSync(t.store.receiptsDir);
    assert.equal(files.length, 1);
    const onDisk = readFileSync(join(t.store.receiptsDir, files[0]), "utf8");
    assert.ok(!onDisk.includes("Budi"));
    assert.ok(!onDisk.includes("15.000.000"));
    assert.ok(onDisk.includes(r.commitment));
  } finally {
    await t.close();
  }
});

test("POST /api/evaluate validates document input", async () => {
  const t = await startApp();
  try {
    assert.equal((await t.post("/api/evaluate", {})).status, 400);
    assert.equal((await t.post("/api/evaluate", { document: "   " })).status, 400);
    assert.equal((await t.post("/api/evaluate", { document: 42 })).status, 400);
    assert.equal((await t.post("/api/evaluate", { document: "x".repeat(200001) })).status, 413);
  } finally {
    await t.close();
  }
});

test("live failure is returned as an error, never silently downgraded to mock", async () => {
  const store = tempStore();
  const failing = async () => {
    throw Object.assign(new Error("NEAR live inference failed: upstream unavailable"), { status: 502, live: true });
  };
  const t = await startApp({ store, evaluate: failing });
  try {
    const { status, body } = await t.post("/api/evaluate", { document: DOC_TEXT });
    assert.equal(status, 502);
    assert.equal(body.live, true);
    assert.match(body.error, /live inference failed/);
    assert.equal(existsSync(store.receiptsDir) ? readdirSync(store.receiptsDir).length : 0, 0);
  } finally {
    await t.close();
  }
});

test("POST /api/commitments returns unsigned testnet tx when no relayer key is set", async () => {
  const t = await startApp();
  try {
    const ev = await t.post("/api/evaluate", { document: DOC_TEXT });
    const commitment = ev.body.commitment;
    const out = await t.post("/api/commitments", { commitment });
    assert.equal(out.status, 200);
    assert.equal(out.body.status, "PENDING_RELAYER");
    assert.equal(out.body.tx.to, REGISTRY);
    assert.equal(out.body.tx.chainId, 97);
    assert.match(out.body.tx.data, /^0x[0-9a-f]+$/);
    assert.equal(out.body.record.status, "PENDING_RELAYER");

    assert.equal((await t.post("/api/commitments", { commitment: "0x" + "00".repeat(32) })).status, 404);
    assert.equal((await t.post("/api/commitments", { commitment: "nope" })).status, 400);
    assert.equal((await t.get("/api/receipts/" + commitment)).status, 200);
    assert.equal((await t.get("/api/receipts/0x" + "00".repeat(32))).status, 404);
  } finally {
    await t.close();
  }
});

test("POST /api/commitments reports PENDING_DEPLOYMENT without registry address", async () => {
  const t = await startApp({ env: { REGISTRY_ADDRESS: "__none__" } });
  try {
    const ev = await t.post("/api/evaluate", { document: DOC_TEXT });
    assert.equal(ev.body.chain.registryAddress, null);
    assert.equal(ev.body.chain.tx, null);
    const out = await t.post("/api/commitments", { commitment: ev.body.commitment });
    assert.equal(out.body.status, "PENDING_DEPLOYMENT");
  } finally {
    await t.close();
  }
});

test("POST /api/verify rejects a MOCK receipt as not attested even when onchain hash matches", async () => {
  let seenHash = null;
  let mockGrade = null;
  const readCommitment = async (hash) => {
    seenHash = hash;
    return { found: true, chainId: 97, registryAddress: REGISTRY, commitmentHash: hash, grade: mockGrade, modelId: MODEL_ID, timestamp: 1790000000, creator: REGISTRY };
  };
  const t = await startApp({ readCommitment });
  try {
    const ev = await t.post("/api/evaluate", { document: DOC_TEXT });
    const r = ev.body.receipt;
    mockGrade = r.grade;
    const out = await t.post("/api/verify", { receipt: r, document: DOC_TEXT });
    assert.equal(out.status, 200);
    assert.equal(out.body.mode, "mock");
    assert.equal(out.body.verdict, "MOCK_NOT_ATTESTED");
    assert.equal(out.body.offlineVerified, false);
    assert.equal(out.body.onchain.status, "MATCH");
    assert.equal(seenHash, r.commitment);
    assert.equal(out.body.attachment.documentHashMatches, true);
    assert.ok(!JSON.stringify(out.body).includes("Budi"));
    assert.ok(!JSON.stringify(out.body).includes("15.000.000"));

    const wrongDoc = await t.post("/api/verify", { receipt: r, document: DOC_TEXT + "!" });
    assert.equal(wrongDoc.body.attachment.documentHashMatches, false);
  } finally {
    await t.close();
  }
});

function signedLiveReceipt() {
  const { result } = makeLiveInputs();
  return buildLiveReceipt({ evaluation: EVAL, completion: COMPLETION, verification: result, documentText: DOC, salt: "0x" + "5a".repeat(32), createdAt: "2026-12-20T00:00:00.000Z" });
}

test("POST /api/verify: live signed receipt VERIFIED with matching onchain record", async () => {
  const r = signedLiveReceipt();
  const readCommitment = async (hash) => ({ found: true, chainId: 97, registryAddress: REGISTRY, commitmentHash: hash, grade: r.grade, modelId: r.model, timestamp: 1790000000, creator: REGISTRY });
  const t = await startApp({ readCommitment });
  try {
    const out = await t.post("/api/verify", { receipt: r, document: DOC });
    assert.equal(out.status, 200);
    assert.equal(out.body.verdict, "VERIFIED", JSON.stringify(out.body.checks));
    assert.equal(out.body.offlineVerified, true);
    assert.equal(out.body.signatureKind, "provider_tee");
    assert.equal(out.body.modelInSignedText, MODEL_ID);
    assert.equal(out.body.onchain.status, "MATCH");
    assert.equal(out.body.onchain.gradeMatches, true);
    assert.equal(out.body.commitment.recomputed, r.commitment);
  } finally {
    await t.close();
  }
});

test("POST /api/verify: onchain mismatch, not registered, and skipped cases", async () => {
  const r = signedLiveReceipt();
  const t1 = await startApp({
    readCommitment: async (hash) => ({ found: true, chainId: 97, registryAddress: REGISTRY, commitmentHash: hash, grade: "D", modelId: MODEL_ID, timestamp: 1790000000, creator: REGISTRY }),
  });
  try {
    const out = await t1.post("/api/verify", { receipt: r });
    assert.equal(out.body.onchain.status, "MISMATCH");
    assert.equal(out.body.verdict, "MISMATCH");
  } finally {
    await t1.close();
  }

  const t2 = await startApp({ readCommitment: async () => ({ found: false, reason: "NOT_REGISTERED" }) });
  try {
    const out = await t2.post("/api/verify", { receipt: r });
    assert.equal(out.body.onchain.status, "NOT_REGISTERED");
    assert.equal(out.body.offlineVerified, true);
    assert.equal(out.body.verdict, "MISMATCH");
  } finally {
    await t2.close();
  }

  // No registry configured at all: offline signature + commitment still VERIFIED, onchain skipped.
  const t3 = await startApp({ env: { REGISTRY_ADDRESS: "__none__" } });
  try {
    const out = await t3.post("/api/verify", { receipt: r });
    assert.equal(out.body.onchain.status, "SKIPPED");
    assert.equal(out.body.verdict, "VERIFIED");
    assert.equal(out.body.checks.find((c) => c.id === "document_hash_matches").detail.startsWith("SKIPPED"), true);
  } finally {
    await t3.close();
  }
});

test("POST /api/verify: tampered grade and tampered signature are NOT_VERIFIED", async () => {
  const r = signedLiveReceipt();
  const readCommitment = async (hash) => ({ found: true, chainId: 97, registryAddress: REGISTRY, commitmentHash: hash, grade: "B", modelId: MODEL_ID, timestamp: 1790000000, creator: REGISTRY });
  const t = await startApp({ readCommitment });
  try {
    const tampered = { ...r, grade: "A" };
    const a = await t.post("/api/verify", { receipt: tampered });
    assert.equal(a.body.verdict, "MISMATCH");
    assert.equal(a.body.checks.find((c) => c.id === "commitment_matches_claim").ok, false);

    const badSig = { ...r, signature: "00".repeat(64) };
    const b = await t.post("/api/verify", { receipt: badSig });
    assert.equal(b.body.verdict, "MISMATCH");
    assert.equal(b.body.checks.find((c) => c.id === "signature_valid").ok, false);
  } finally {
    await t.close();
  }
});

test("POST /api/verify: bad input and registry override from request", async () => {
  let usedAddress = null;
  const readCommitment = async (_hash, { registryAddress }) => {
    usedAddress = registryAddress;
    return { found: false, reason: "NOT_REGISTERED" };
  };
  const t = await startApp({ readCommitment });
  try {
    assert.equal((await t.post("/api/verify", { receipt: "not json" })).status, 400);
    assert.equal((await t.post("/api/verify", { receipt: [] })).status, 400);
    assert.equal((await t.post("/api/verify", {})).status, 400);
    const r = signedLiveReceipt();
    const override = "0x" + "cd".repeat(20);
    await t.post("/api/verify", { receipt: r, registryAddress: override });
    assert.equal(usedAddress, override);
  } finally {
    await t.close();
  }
});

test("static frontend is served", async () => {
  const t = await startApp();
  try {
    const html = await t.get("/");
    assert.equal(html.status, 200);
    assert.match(html.body, /SealedVerdict/);
    assert.match(html.body, /Prove the verdict\. Never expose the evidence\./);
    assert.match(html.body, /screen-submit/);
    assert.match(html.body, /result-body/);
    assert.match(html.body, /screen-verify/);
    assert.match(html.body, /share\.js/);
    for (const asset of ["/app.js", "/result.js", "/verify.js", "/share.js", "/styles.css"]) {
      const res = await fetch(t.base + asset);
      assert.equal(res.status, 200, asset);
    }
  } finally {
    await t.close();
  }
});
