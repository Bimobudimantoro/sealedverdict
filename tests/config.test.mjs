import test from "node:test";
import assert from "node:assert/strict";
import { estimateCostUsd, MAX_TOKENS, PRICE_INPUT_PER_M_USD, PRICE_OUTPUT_PER_M_USD, MODEL_ID, NEAR_BASE_URL, BSC_TESTNET_CHAIN_ID, getHost, getPort } from "../backend/src/config.mjs";

test("price constants and max_tokens floor", () => {
  assert.equal(MODEL_ID, "z-ai/glm-5.3-flash");
  assert.equal(NEAR_BASE_URL, "https://cloud-api.near.ai/v1");
  assert.equal(BSC_TESTNET_CHAIN_ID, 97);
  assert.equal(PRICE_INPUT_PER_M_USD, 0.08);
  assert.equal(PRICE_OUTPUT_PER_M_USD, 0.5);
  assert.ok(MAX_TOKENS >= 1500, `MAX_TOKENS=${MAX_TOKENS}`);
});

test("estimateCostUsd uses prompt and completion tokens", () => {
  assert.equal(estimateCostUsd({ prompt_tokens: 220, completion_tokens: 543 }), 0.0002891);
  assert.equal(estimateCostUsd({ prompt_tokens: 1_000_000, completion_tokens: 0 }), 0.08);
  assert.equal(estimateCostUsd({ prompt_tokens: 0, completion_tokens: 1_000_000 }), 0.5);
  assert.equal(estimateCostUsd(null), null);
});

test("host binding: local without PORT stays on 127.0.0.1:8787", () => {
  const env = {};
  assert.equal(getHost(env), "127.0.0.1");
  assert.equal(getPort(env), 8787);
});

test("host binding: hosting with PORT=10000 binds 0.0.0.0:10000", () => {
  const env = { PORT: "10000" };
  assert.equal(getHost(env), "0.0.0.0");
  assert.equal(getPort(env), 10000);
});

test("host binding: explicit HOST wins over PORT and over the local default", () => {
  assert.equal(getHost({ PORT: "10000", HOST: "0.0.0.0" }), "0.0.0.0");
  assert.equal(getHost({ PORT: "10000", HOST: "127.0.0.1" }), "127.0.0.1");
  assert.equal(getHost({ HOST: "::1" }), "::1");
  assert.equal(getHost({ HOST: " 10.0.0.5 " }), "10.0.0.5");
  assert.equal(getHost({ HOST: "   ", PORT: "10000" }), "0.0.0.0", "blank HOST is treated as unset");
  assert.equal(getPort({ PORT: "10000", HOST: "127.0.0.1" }), 10000);
});

test("host and port fall back safely on invalid PORT", () => {
  assert.equal(getPort({ PORT: "abc" }), 8787);
  assert.equal(getPort({ PORT: "0" }), 8787);
  assert.equal(getPort({ PORT: "-5" }), 8787);
  assert.equal(getHost({ PORT: "abc" }), "0.0.0.0", "PORT is set, so hosting mode applies; the port itself falls back to 8787");
});

test("engines and .node-version pin Node 24 LTS line", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { REPO_DIR } = await import("../backend/src/config.mjs");
  const pkg = JSON.parse(readFileSync(join(REPO_DIR, "package.json"), "utf8"));
  assert.equal(pkg.engines.node, ">=24.22.1 <27");
  assert.equal(readFileSync(join(REPO_DIR, ".node-version"), "utf8").trim(), "24.24.0");
});
