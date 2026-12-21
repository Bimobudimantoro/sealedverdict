// Central configuration for SealedVerdict backend.
// Secrets are read from env only and never logged.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = join(here, "..");
export const REPO_DIR = join(BACKEND_DIR, "..");
// Local .env (created by the owner, gitignored) is loaded once without
// overriding variables already present in the process environment.
// Values are never printed or logged.
try {
  const envFile = join(REPO_DIR, ".env");
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
      if (process.env[m[1]] === undefined || process.env[m[1]] === "") process.env[m[1]] = value;
    }
  }
} catch {
  // A missing or unreadable .env is fine: MOCK mode applies.
}
export const FRONTEND_DIR = join(REPO_DIR, "frontend");
export const DATA_DIR = join(BACKEND_DIR, "data");
export const RECEIPTS_DIR = join(DATA_DIR, "receipts");
export const COMMITMENTS_FILE = join(DATA_DIR, "commitments.json");

export const NEAR_BASE_URL = "https://cloud-api.near.ai/v1";
export const MODEL_ID = "z-ai/glm-5.3-flash";
export const MOCK_SIGNATURE_KIND = "mock";
// Published NEAR AI Cloud pricing for z-ai/glm-5.3-flash (USD per 1M tokens).
export const PRICE_INPUT_PER_M_USD = 0.08;
export const PRICE_OUTPUT_PER_M_USD = 0.5;
// Reasoning models can spend tokens before the JSON answer; keep headroom so
// the JSON answer is never cut off.
export const MAX_TOKENS = 1500;

export function estimateCostUsd(usage) {
  if (!usage) return null;
  const input = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0);
  const output = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  return Number(((input * PRICE_INPUT_PER_M_USD + output * PRICE_OUTPUT_PER_M_USD) / 1_000_000).toFixed(8));
}

export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_TESTNET_RPC_DEFAULT = "https://bsc-testnet-rpc.publicnode.com";
export const BSC_TESTNET_EXPLORER = "https://testnet.bscscan.com";

// API key is read from NEAR_AI_API_KEY (primary). NEARAI_API_KEY is accepted as
// a fallback because that is the name used in the NEAR SDK docs.
export function getNearApiKey(env = process.env) {
  return env.NEAR_AI_API_KEY || env.NEARAI_API_KEY || "";
}

export function getMode(env = process.env) {
  return getNearApiKey(env) ? "live" : "mock";
}

export function getRpcUrl(env = process.env) {
  return env.BSC_TESTNET_RPC_URL || BSC_TESTNET_RPC_DEFAULT;
}

// Registry address: env REGISTRY_ADDRESS, else contracts/deployments/bsc-testnet.json.
export function getRegistryAddress(env = process.env) {
  // "__none__" is an explicit sentinel meaning "no registry" (used by tests).
  // An empty value means "not set", so the deployment file is used.
  if (env.REGISTRY_ADDRESS === "__none__") return "";
  if (env.REGISTRY_ADDRESS) return env.REGISTRY_ADDRESS;
  const file = join(REPO_DIR, "contracts", "deployments", "bsc-testnet.json");
  if (!existsSync(file)) return "";
  try {
    const rec = JSON.parse(readFileSync(file, "utf8"));
    return rec.address || "";
  } catch {
    return "";
  }
}

export function getRelayerKey(env = process.env) {
  // Accept both names; both are optional testnet-only keys.
  return env.BNB_TESTNET_PRIVATE_KEY || env.RELAYER_PRIVATE_KEY || "";
}

export function getPort(env = process.env) {
  const n = Number(env.PORT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 8787;
}

// Bind host: an explicit HOST always wins. Otherwise a hosting platform that
// injects PORT (Render, Heroku, Fly, ...) needs 0.0.0.0 to pass its port scan;
// local runs without PORT stay on 127.0.0.1.
export function getHost(env = process.env) {
  if (typeof env.HOST === "string" && env.HOST.trim() !== "") return env.HOST.trim();
  if (typeof env.PORT === "string" && env.PORT.trim() !== "") return "0.0.0.0";
  return "127.0.0.1";
}

// Trust proxy: when running behind Render (or a similar reverse proxy that
// appends the real client IP to X-Forwarded-For), set TRUST_PROXY=1 so the
// rate limiter buckets by the real client IP instead of the shared proxy IP.
// The last entry of X-Forwarded-For is used, because the proxy appends the
// real client IP at the end; client-supplied spoofed entries to its left are
// ignored. Never set this when the server is reachable directly without a
// trusted proxy, because a client could then forge the header.
export function trustProxy(env = process.env) {
  const v = String(env.TRUST_PROXY || "").trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  // Render sets RENDER=true automatically on every service; its dashboard
  // cannot always be edited, so treat that as the trusted-proxy signal too.
  return String(env.RENDER || "").trim().toLowerCase() === "true";
}

// Concurrency and daily-quota guards for /api/evaluate (credit drain protection).
export function evalConcurrency(env = process.env) {
  const n = Number(env.EVAL_MAX_CONCURRENT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 2;
}
export function evalDailyQuota(env = process.env) {
  const n = Number(env.EVAL_DAILY_QUOTA);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 50;
}
