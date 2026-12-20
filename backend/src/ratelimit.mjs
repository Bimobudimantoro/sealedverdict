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

export function clientIp(req) {
  // Direct socket address; no trust proxy, so X-Forwarded-For is ignored.
  return req.socket?.remoteAddress || req.ip || "unknown";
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
    const ip = clientIp(req);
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
