import test from "node:test";
import assert from "node:assert/strict";
import { estimateCostUsd, MAX_TOKENS, PRICE_INPUT_PER_M_USD, PRICE_OUTPUT_PER_M_USD, MODEL_ID, NEAR_BASE_URL, BSC_TESTNET_CHAIN_ID } from "../backend/src/config.mjs";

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
