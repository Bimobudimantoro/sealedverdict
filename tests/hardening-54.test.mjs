import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../backend/src/app.mjs";
import { createStore } from "../backend/src/store.mjs";
import { clientIp, rateLimitSettings } from "../backend/src/ratelimit.mjs";
import { ok } from "node:assert";
import { MODEL_ID } from "../backend/src/config.mjs";

const REGISTRY = "0x" + "ab".repeat(20);
function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), "sv-54-"));
  return createStore({ receiptsDir: join(dir, "receipts"), commitmentsFile: join(dir, "commitments.json") });
}
async function startApp(opts = {}) {
  const store = opts.store || tempStore();
  const app = createApp({ env: opts.env ?? { REGISTRY_ADDRESS: REGISTRY }, store, evaluate: opts.evaluate, readCommitment: opts.readCommitment });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function get(path, headers = {}) { const res = await fetch(base + path, { headers }); const type = res.headers.get("content-type") || ""; return { status: res.status, headers: res.headers, body: type.includes("json") ? await res.json() : await res.text() }; }
  async function post(path, payload, headers = {}, raw = false) { const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: raw ? payload : JSON.stringify(payload) }); const type = res.headers.get("content-type") || ""; return { status: res.status, headers: res.headers, body: type.includes("json") ? await res.json() : await res.text() }; }
  return { base, get, post, close: () => new Promise((r) => server.close(r)) };
}
test("real client IP: trusted proxy uses the last X-Forwarded-For entry; spoofed entries are ignored", () => {
  const trusted = { TRUST_PROXY: "1" };
  // Render appends the real client IP at the end; client-supplied entries sit to its left.
  const req = { socket: { remoteAddress: "10.0.0.1" }, headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.10" } };
  assert.equal(clientIp(req, trusted), "203.0.113.10");
  assert.equal(clientIp(req, {}), "10.0.0.1", "without TRUST_PROXY the header is ignored");
  assert.equal(clientIp({ socket: { remoteAddress: "::ffff:203.0.113.7" }, headers: {} }, trusted), "203.0.113.7");
  assert.equal(clientIp({ socket: { remoteAddress: "10.0.0.1" }, headers: { "x-forwarded-for": "203.0.113.10:5555" } }, trusted), "203.0.113.10");
});

test("RENDER=true without TRUST_PROXY enables real client IP from the last X-Forwarded-For entry", () => {
  const render = { RENDER: "true" };
  const req = { socket: { remoteAddress: "10.0.0.1" }, headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.10" } };
  assert.equal(clientIp(req, render), "203.0.113.10");
  assert.equal(clientIp({ socket: { remoteAddress: "10.0.0.1" }, headers: { "x-forwarded-for": "203.0.113.77" } }, { RENDER: "TRUE" }), "203.0.113.77");
  // Outside Render without TRUST_PROXY the fake header is ignored.
  assert.equal(clientIp(req, {}), "10.0.0.1");
  assert.equal(clientIp(req, { RENDER: "false" }), "10.0.0.1");
  assert.equal(clientIp(req, { RENDER: "1" }), "10.0.0.1");
});

test("rate limit on Render (RENDER=true, no TRUST_PROXY): separate real IP buckets, no spoof bypass", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, RENDER: "true", RATE_LIMIT_COMMIT_MAX: "1", RATE_LIMIT_WINDOW_MS: "60000" };
  const t = await startApp({ env });
  try {
    const bad = { commitment: "nope" };
    assert.equal((await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.10" })).status, 400);
    assert.equal((await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.10" })).status, 429);
    assert.equal((await t.post("/api/commitments", bad, { "X-Forwarded-For": "1.2.3.4, 203.0.113.10" })).status, 429, "forged left entry stays in the same bucket");
    assert.equal((await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.11" })).status, 400, "different real IP has its own bucket");
  } finally { await t.close(); }
});

test("rate limit behind Render: two real client IPs get separate buckets; forged left entry does not change the bucket", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, TRUST_PROXY: "1", RATE_LIMIT_COMMIT_MAX: "2", RATE_LIMIT_WINDOW_MS: "60000" };
  const t = await startApp({ env });
  try {
    const bad = { commitment: "nope" };
    const a1 = await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.10" });
    const a2 = await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.10" });
    const a3 = await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.10" });
    assert.equal(a1.status, 400); assert.equal(a2.status, 400);
    assert.equal(a3.status, 429, "same real client IP is limited");

    // Different real client IP (proxy-appended last) has its own bucket.
    const b1 = await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.11" });
    assert.equal(b1.status, 400, "second client IP must not inherit the first client's 429");

    // Spoofing: client adds a fake first entry; proxy appends the same real IP last -> same bucket.
    const spoof = await t.post("/api/commitments", bad, { "X-Forwarded-For": "1.2.3.4, 203.0.113.10" });
    assert.equal(spoof.status, 429, "forged left entry must not bypass the real-IP bucket");
  } finally { await t.close(); }
});

test("direct requests (no trusted proxy) ignore X-Forwarded-For entirely", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, RATE_LIMIT_COMMIT_MAX: "1", RATE_LIMIT_WINDOW_MS: "60000" };
  const t = await startApp({ env });
  try {
    const bad = { commitment: "nope" };
    assert.equal((await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.1" })).status, 400);
    assert.equal((await t.post("/api/commitments", bad, { "X-Forwarded-For": "203.0.113.2" })).status, 429);
  } finally { await t.close(); }
});

test("evaluate concurrency cap: at most 2 running, the third gets an honest 429 EVAL_BUSY, then recovers", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, RATE_LIMIT_EVAL_MAX: "100", EVAL_MAX_CONCURRENT: "2" };
  const pending = []; let running = 0; let peak = 0;
  const evaluate = () => new Promise((resolve) => { running += 1; peak = Math.max(peak, running); pending.push(() => { running -= 1; resolve({ mode: "mock", receipt: { grade: "A", reason: "r", mode: "mock", commitment: "0x" + "11".repeat(32), model: MODEL_ID, usage: null } }); }); });
  const t = await startApp({ env, evaluate });
  try {
    const p1 = t.post("/api/evaluate", { document: "doc one" });
    const p2 = t.post("/api/evaluate", { document: "doc two" });
    await new Promise((r) => setTimeout(r, 120));
    const third = await t.post("/api/evaluate", { document: "doc three" });
    assert.equal(third.status, 429);
    assert.equal(third.body.code, "EVAL_BUSY");
    assert.match(third.body.error, /busy/i);
    assert.equal(third.headers.get("retry-after"), "5");
    assert.equal(peak, 2, "never more than 2 concurrent evaluations");
    pending.shift()();
    await new Promise((r) => setTimeout(r, 40));
    pending.shift()();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.status, 200); assert.equal(r2.status, 200);
    const p4 = t.post("/api/evaluate", { document: "doc four" });
    await new Promise((r) => setTimeout(r, 80));
    pending.shift()();
    assert.equal((await p4).status, 200, "slot is released after completion");
  } finally { await t.close(); }
});

test("global daily evaluate quota: applies across IPs, resets next UTC day, message is honest", async () => {
  const env = { REGISTRY_ADDRESS: REGISTRY, RATE_LIMIT_EVAL_MAX: "100", EVAL_DAILY_QUOTA: "2", TRUST_PROXY: "1" };
  const evaluate = async () => ({ mode: "mock", receipt: { grade: "A", reason: "r", mode: "mock", commitment: "0x" + "22".repeat(32), model: MODEL_ID, usage: null } });
  const t = await startApp({ env, evaluate });
  try {
    const ok1 = await t.post("/api/evaluate", { document: "one" }, { "X-Forwarded-For": "203.0.113.1" });
    const ok2 = await t.post("/api/evaluate", { document: "two" }, { "X-Forwarded-For": "203.0.113.2" });
    assert.equal(ok1.status, 200); assert.equal(ok2.status, 200);
    const over = await t.post("/api/evaluate", { document: "three" }, { "X-Forwarded-For": "203.0.113.3" });
    assert.equal(over.status, 429);
    assert.equal(over.body.code, "EVAL_DAILY_QUOTA");
    assert.match(over.body.error, /daily demo quota/i);
    assert.match(over.body.error, /resets at midnight UTC/i);
    assert.equal(over.body.quotaPerDay, 2);
    assert.ok(over.body.retryAfterSeconds > 0);
  } finally { await t.close(); }
});
test("security headers present on page, static asset and API", async () => {
  const t = await startApp();
  try {
    for (const path of ["/", "/styles.css", "/api/health"]) {
      const r = await t.get(path);
      const h = r.headers;
      const csp = h.get("content-security-policy") || "";
      assert.match(csp, /default-src 'self'/, path);
      assert.match(csp, /script-src 'self'/, path);
      assert.match(csp, /frame-ancestors 'none'/, path);
      assert.match(csp, /object-src 'none'/, path);
      assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(csp), path + " CSP must stay strict");
      assert.equal(h.get("x-content-type-options"), "nosniff", path);
      assert.equal(h.get("x-frame-options"), "DENY", path);
      assert.equal(h.get("referrer-policy"), "no-referrer", path);
      assert.match(h.get("permissions-policy") || "", /camera=\(\)/, path);
      assert.equal(h.get("x-powered-by"), null, path);
    }
  } finally { await t.close(); }
});

test("malformed JSON gets a generic 400 without parser details, code or stack", async () => {
  const t = await startApp();
  try {
    for (const path of ["/api/evaluate", "/api/verify", "/api/commitments"]) {
      const r = await t.post(path, '{"document": "broken', {}, true);
      assert.equal(r.status, 400, path);
      assert.equal(r.body.error, "Invalid JSON body.");
      assert.equal(r.body.code, "INVALID_JSON");
      const raw = JSON.stringify(r.body);
      assert.ok(!/Unexpected|position|JSON\.parse|at |SyntaxError|stack/i.test(raw), "no parser internals: " + raw);
    }
  } finally { await t.close(); }
});

test("404s: API returns JSON, web returns the Notary Vault page; no stack traces", async () => {
  const t = await startApp();
  try {
    const api = await t.get("/api/does-not-exist");
    assert.equal(api.status, 404);
    assert.match(api.headers.get("content-type") || "", /application\/json/);
    assert.equal(api.body.error, "Not found");
    assert.equal(api.body.code, "NOT_FOUND");
    const web = await t.get("/no-such-page");
    assert.equal(web.status, 404);
    assert.match(web.headers.get("content-type") || "", /text\/html/);
    assert.match(web.body, /No such <em>exhibit\.<\/em>/);
    assert.match(web.body, /Notary Vault/);
    assert.ok(!/at \w+ \(|node_modules|Error:/.test(web.body));
  } finally { await t.close(); }
});


