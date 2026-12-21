// Small in-memory per-IP rate limiter (fixed window). No external dependency.
// Configured through env so tests can use tight limits:
//   RATE_LIMIT_WINDOW_MS  (default 60000)
//   RATE_LIMIT_EVAL_MAX   (default 10  per window per IP, POST /api/evaluate)
//   RATE_LIMIT_COMMIT_MAX (default 10  per window per IP, POST /api/commitments)
//   RATE_LIMIT_VERIFY_MAX (default 60  per window per IP, POST /api/verify)

export const RATE_LIMIT_DEFAULTS = {
  windowMs: 60_000,
  evaluateMax: 10,
  commitMax: 10,
  verifyMax: 60,
};

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function rateLimitSettings(env = process.env) {
  return {
    windowMs: num(env.RATE_LIMIT_WINDOW_MS, RATE_LIMIT_DEFAULTS.windowMs),
    evaluateMax: num(env.RATE_LIMIT_EVAL_MAX, RATE_LIMIT_DEFAULTS.evaluateMax),
    commitMax: num(env.RATE_LIMIT_COMMIT_MAX, RATE_LIMIT_DEFAULTS.commitMax),
    verifyMax: num(env.RATE_LIMIT_VERIFY_MAX, RATE_LIMIT_DEFAULTS.verifyMax),
  };
}

import { trustProxy } from "./config.mjs";

function normalizeIp(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    return end > -1 ? s.slice(1, end) : s;
  }
  const v4port = s.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (v4port) return v4port[1];
  return s.replace(/^::ffff:/i, "");
}

export function clientIp(req, env = process.env) {
  const socket = normalizeIp(req.socket?.remoteAddress || req.ip || "unknown");
  // Behind a trusted reverse proxy (Render: TRUST_PROXY=1) the proxy appends
  // the real client IP at the end of X-Forwarded-For. Only that last entry is
  // trusted; earlier entries can be forged by the client and are ignored.
  if (trustProxy(env)) {
    const header = req.headers?.["x-forwarded-for"];
    const raw = Array.isArray(header) ? header.join(",") : String(header || "");
    const parts = raw.split(",").map(normalizeIp).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return socket || "unknown";
}

// Returns middleware for one bucket. `getMax(settings)` picks the limit.
export function createRateLimiter({ env = process.env, bucket, getMax, now = () => Date.now() } = {}) {
  const hits = new Map();

  function sweep(t) {
    if (hits.size < 5000) return;
    for (const [key, entry] of hits) {
      if (entry.resetAt <= t) hits.delete(key);
    }
  }

  return function rateLimit(req, res, next) {
    const settings = rateLimitSettings(env);
    const max = getMax(settings);
    const ip = clientIp(req, env);
    const key = `${bucket}:${ip}`;
    const t = now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      entry = { count: 0, resetAt: t + settings.windowMs };
      hits.set(key, entry);
      sweep(t);
    }
    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - t) / 1000));
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));
    if (entry.count > max) {
      res.setHeader("Retry-After", String(resetSeconds));
      return res.status(429).json({
        error: `Rate limit exceeded for this action (${max} per ${Math.round(settings.windowMs / 1000)}s). Try again in ${resetSeconds}s.`,
        code: "RATE_LIMITED",
        retryAfterSeconds: resetSeconds,
      });
    }
    next();
  };
}

export function resetRateLimiterStateForTests() {
  // Kept for symmetry; each createApp() call builds its own limiter instances.
}
