// Express app for SealedVerdict backend relay.
// The relay evaluates a document, keeps the signed receipt, and talks to BNB
// testnet. It never logs or stores raw documents; only hashes leave this layer.
import { timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import express from "express";
import {
  MODEL_ID,
  FRONTEND_DIR,
  BSC_TESTNET_CHAIN_ID,
  getMode,
  getRegistryAddress,
  getRelayerKey,
  evalConcurrency,
  evalDailyQuota,
} from "./config.mjs";
import { evaluateDocument } from "./evaluator.mjs";
import { verifyReceiptOffline } from "./receipt-verify.mjs";
import { computeCommitment, parseSignedText } from "./commitment.mjs";
import { defaultStore } from "./store.mjs";
import { registerOnchain, readOnchainCommitment, buildRegisterTx } from "./chain.mjs";
import { createRateLimiter } from "./ratelimit.mjs";
import { SAMPLES } from "./samples.mjs";
import { PINNED_SIGNERS_SOURCE } from "./pinned-signers.mjs";

const HEX32 = /^0x[0-9a-fA-F]{64}$/;
const JSON_BODY_LIMIT = "256kb";

function registryInfo(env) {
  return {
    chainId: BSC_TESTNET_CHAIN_ID,
    network: "bsc-testnet",
    registryAddress: getRegistryAddress(env) || null,
    relayerConfigured: Boolean(getRelayerKey(env)),
  };
}

export function createApp({
  env = process.env,
  store = defaultStore,
  evaluate = evaluateDocument,
  readCommitment = readOnchainCommitment,
  pinnedSigners = undefined, // defaults to the official pinned allowlist in pinned-signers.mjs
} = {}) {
  const app = express();
  app.disable("x-powered-by");

  // Security headers on every response (pages, assets and API).
  const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  app.use((_req, res, next) => {
    res.setHeader("Content-Security-Policy", CSP);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    next();
  });

  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  // Global evaluate protection (credit-drain guard): at most N concurrent
  // evaluations (default 2) and a daily global quota (default 50).
  let evaluateRunning = 0;
  let evaluateDay = new Date().toISOString().slice(0, 10);
  let evaluateDayCount = 0;
  function rollDay() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== evaluateDay) {
      evaluateDay = today;
      evaluateDayCount = 0;
    }
  }
  const limitEvaluate = createRateLimiter({ env, bucket: "evaluate", getMax: (s) => s.evaluateMax });
  const limitCommit = createRateLimiter({ env, bucket: "commit", getMax: (s) => s.commitMax });
  const limitVerify = createRateLimiter({ env, bucket: "verify", getMax: (s) => s.verifyMax });

  app.get("/api/samples", (_req, res) => {
    res.json({ synthetic: true, samples: SAMPLES.map(({ id, label, hint, text }) => ({ id, label, hint, text })) });
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "SealedVerdict",
      mode: getMode(env),
      model: MODEL_ID,
      livePending: getMode(env) === "mock",
      chain: registryInfo(env),
      note: "mode=mock means no NEAR_AI_API_KEY is configured; grades are labeled MOCK, not TEE inference.",
    });
  });

  // Evaluate a document. Returns grade + reason + receipt + commitment + unsigned register tx.
  app.post("/api/evaluate", limitEvaluate, async (req, res, next) => {
    rollDay();
    const quota = evalDailyQuota(env);
    if (evaluateDayCount >= quota) {
      return res.status(429).json({
        error: "The shared daily demo quota for live TEE evaluations is used up. It resets at midnight UTC. You can still open the public verifier or paste an existing receipt.",
        code: "EVAL_DAILY_QUOTA",
        quotaPerDay: quota,
        retryAfterSeconds: Math.max(1, Math.ceil((Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1) - Date.now()) / 1000)),
      });
    }
    const maxConcurrent = evalConcurrency(env);
    if (evaluateRunning >= maxConcurrent) {
      res.setHeader("Retry-After", "5");
      return res.status(429).json({
        error: "The evaluator is busy right now (max 2 live evaluations at once to protect the demo budget). Please try again in a few seconds.",
        code: "EVAL_BUSY",
        retryAfterSeconds: 5,
      });
    }
    evaluateRunning += 1;
    evaluateDayCount += 1;
    try {
      const document = req.body?.document;
      const out = await evaluate(document, { env });
      const receipt = out.receipt;
      store.saveReceipt(receipt);
      const tx = buildRegisterTx({
        commitment: receipt.commitment,
        grade: receipt.grade,
        modelId: MODEL_ID,
        registryAddress: getRegistryAddress(env),
      });
      res.json({
        mode: out.mode,
        live: out.mode === "live",
        model: MODEL_ID,
        receipt,
        commitment: receipt.commitment,
        chain: { ...registryInfo(env), tx },
      });
    } catch (err) {
      next(err);
    } finally {
      evaluateRunning = Math.max(0, evaluateRunning - 1);
    }
  });

  // Register an existing commitment on BSC testnet (relayer) or return unsigned tx.
  app.post("/api/commitments", limitCommit, async (req, res, next) => {
    try {
      const commitment = String(req.body?.commitment || "").toLowerCase();
      if (!HEX32.test(commitment)) return res.status(400).json({ error: "Field 'commitment' must be a 32-byte hex hash" });
      const receipt = store.getReceipt(commitment);
      if (!receipt) return res.status(404).json({ error: "Unknown commitment: no stored receipt" });
      if (receipt.commitment !== commitment) return res.status(400).json({ error: "Stored receipt commitment mismatch" });
      const out = await registerOnchain({ commitment, grade: receipt.grade, modelId: MODEL_ID, env });
      if (out.status === "REGISTERED" && !out.txHash) {
        // Already onchain from an earlier registration: reuse the stored tx record.
        const prev = store.getCommitmentRecord(commitment);
        if (prev?.txHash) {
          out.txHash = prev.txHash;
          out.blockNumber = prev.blockNumber ?? null;
          out.gasUsed = prev.gasUsed ?? null;
          out.effectiveGasPriceWei = prev.effectiveGasPriceWei ?? null;
          out.explorer = `https://testnet.bscscan.com/tx/${prev.txHash}`;
        }
      }
      const record = store.upsertCommitmentRecord({
        commitment,
        grade: receipt.grade,
        modelId: MODEL_ID,
        mode: receipt.mode,
        status: out.status,
        txHash: out.txHash || null,
        blockNumber: out.blockNumber ?? null,
        gasUsed: out.gasUsed ?? null,
        effectiveGasPriceWei: out.effectiveGasPriceWei ?? null,
        creator: out.creator || null,
        updatedAt: new Date().toISOString(),
      });
      res.json({ ...out, record });
    } catch (err) {
      next(err);
    }
  });

  // Verify a receipt (and optional document) without returning the document.
  app.post("/api/verify", limitVerify, async (req, res, next) => {
    try {
      let receipt = req.body?.receipt;
      if (typeof receipt === "string") {
        try {
          receipt = JSON.parse(receipt);
        } catch {
          return res.status(400).json({ error: "Receipt is not valid JSON" });
        }
      }
      if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
        return res.status(400).json({ error: "Field 'receipt' must be a JSON object" });
      }
      const document = typeof req.body?.document === "string" && req.body.document.length > 0 ? req.body.document : null;
      const offline = pinnedSigners
        ? verifyReceiptOffline(receipt, { documentText: document, pinnedSigners })
        : verifyReceiptOffline(receipt, { documentText: document });

      // Recompute commitment independently of the value carried in the receipt.
      let recomputed = null;
      try {
        recomputed = computeCommitment(receipt);
      } catch {
        recomputed = null;
      }
      const claimed = typeof receipt.commitment === "string" ? receipt.commitment.toLowerCase() : null;
      const commitmentMatchesClaim = Boolean(recomputed && claimed && recomputed === claimed);
      const lookupHash = recomputed || claimed;

      // The registry address always comes from server configuration. Any
      // registryAddress sent in the request body is ignored on purpose.
      const registryAddress = getRegistryAddress(env) || null;
      const requestedRegistryIgnored =
        typeof req.body?.registryAddress === "string" && req.body.registryAddress.length > 0 && req.body.registryAddress !== registryAddress;

      let onchain = { status: "SKIPPED", detail: "No commitment hash available to look up" };
      if (lookupHash && HEX32.test(lookupHash) && !registryAddress) {
        onchain = { status: "SKIPPED", detail: "CommitmentRegistry not deployed yet (no address configured)" };
      }
      if (lookupHash && HEX32.test(lookupHash) && registryAddress) {
        const rec = await readCommitment(lookupHash, { registryAddress });
        if (rec.found) {
          const gradeMatches = rec.grade === receipt.grade;
          const modelMatches = rec.modelId === receipt.model;
          const regTx = typeof receipt?.registration?.txHash === "string" && /^0x[0-9a-fA-F]{64}$/.test(receipt.registration.txHash) ? receipt.registration.txHash : null;
          onchain = {
            status: gradeMatches && modelMatches ? "MATCH" : "MISMATCH",
            chainId: rec.chainId,
            registryAddress: rec.registryAddress,
            commitmentHash: rec.commitmentHash,
            grade: rec.grade,
            modelId: rec.modelId,
            timestamp: rec.timestamp,
            timestampIso: new Date(rec.timestamp * 1000).toISOString(),
            creator: rec.creator,
            gradeMatches,
            modelMatches,
            explorer: rec.explorer,
            registerTx: regTx,
            registerTxExplorer: regTx ? `https://testnet.bscscan.com/tx/${regTx}` : null,
          };
        } else if (rec.reason === "REGISTRY_NOT_DEPLOYED") {
          onchain = { status: "SKIPPED", detail: "CommitmentRegistry not deployed yet (no address configured)" };
        } else {
          onchain = { status: "NOT_REGISTERED", detail: rec.reason, rpcDetail: rec.detail || null };
        }
      }

      const parsed = parseSignedText(receipt.signedText, receipt.signatureKind);
      const attachment = {
        documentSupplied: Boolean(document),
        documentHashMatches: document ? offline.checks.find((c) => c.id === "document_hash_matches")?.ok === true : null,
      };

      // VERIFIED only when every offline check passes AND the official registry
      // returns MATCH. Missing onchain registration is its own verdict; a skipped
      // onchain check (no registry configured) can never produce VERIFIED.
      let verdict;
      if (offline.mode === "mock") verdict = "MOCK_NOT_ATTESTED";
      else if (!offline.verified || !commitmentMatchesClaim) verdict = "MISMATCH";
      else if (onchain.status === "NOT_REGISTERED") verdict = "NOT_REGISTERED";
      else if (onchain.status === "MATCH") verdict = "VERIFIED";
      else verdict = "MISMATCH";

      res.json({
        verdict,
        offlineVerified: offline.verified,
        mode: offline.mode,
        signatureKind: offline.signatureKind,
        modelInSignedText: parsed?.modelId || null,
        checks: offline.checks.concat([
          {
            id: "commitment_matches_claim",
            ok: commitmentMatchesClaim,
            detail: commitmentMatchesClaim ? "Receipt commitment equals recomputed commitment" : "Receipt commitment differs from recomputed commitment",
          },
        ]),
        commitment: { recomputed, claimed },
        onchain,
        registrySource: "server-config",
        requestedRegistryIgnored,
        pinnedSignersSource: PINNED_SIGNERS_SOURCE,
        attachment,
        notes: [
          "Verifier does not display or store the document. If supplied, it is hashed in memory only.",
          "Mock receipts are labeled MOCK and are never attested TEE inference.",
          "Offline signature validity proves the signer signed signedText. The signer is pinned to the official NEAR signer allowlist for z-ai/glm-5.3-flash; a self-made key is rejected.",
          "The registry contract address comes from server configuration; any registryAddress sent by the client is ignored.",
          "VERIFIED requires every offline check to pass and an onchain MATCH at the official registry.",
          "It does not prove the document is genuine.",
        ],
      });
    } catch (err) {
      next(err);
    }
  });

  // Stored receipts include salt and the document hash hint: never public.
  // Disabled unless RECEIPT_ACCESS_TOKEN is set on the server; with a token,
  // callers must present it as "Authorization: Bearer <token>" or X-Receipt-Token.
  // Missing, wrong or unconfigured token is always rejected.
  app.get("/api/receipts/:commitment", (req, res) => {
    const token = String(env.RECEIPT_ACCESS_TOKEN || "");
    if (!token) return res.status(404).json({ error: "Not found" });
    const auth = String(req.headers.authorization || "");
    const presented = auth.toLowerCase().startsWith("bearer ")
      ? auth.slice(7).trim()
      : String(req.headers["x-receipt-token"] || "").trim();
    const a = Buffer.from(presented, "utf8");
    const b = Buffer.from(token, "utf8");
    const ok = a.length === b.length && timingSafeEqual(a, b);
    if (!ok) return res.status(403).json({ error: "Receipt access token required" });
    const receipt = store.getReceipt(String(req.params.commitment || "").toLowerCase());
    if (!receipt) return res.status(404).json({ error: "Receipt not found" });
    res.json({ receipt });
  });

  app.use(express.static(FRONTEND_DIR, { index: "index.html", extensions: ["html"] }));

  // Unknown API route: JSON 404, never HTML.
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) {
      return res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
    }
    next();
  });

  // Unknown web page: simple Notary Vault 404 page.
  app.use((_req, res) => {
    res.status(404).sendFile(join(FRONTEND_DIR, "404.html"));
  });

  // Error handler: never echo request body, parser internals, stack traces or secrets.
  app.use((err, _req, res, _next) => {
    const bodyTooLarge = err?.type === "entity.too.large";
    const badJson =
      err?.type === "entity.parse.failed" ||
      (err instanceof SyntaxError && Number(err?.status) === 400 && "body" in err);
    if (badJson) {
      return res.status(400).json({ error: "Invalid JSON body.", code: "INVALID_JSON" });
    }
    const status = bodyTooLarge ? 413 : Number(err?.status) || 500;
    const message = bodyTooLarge
      ? "Request body too large. Max JSON body is 256 KB; max document is 200,000 characters."
      : status >= 500 && status !== 502 && status !== 504
        ? "Internal server error."
        : String(err?.message || "Request failed").slice(0, 300);
    res.status(status).json({
      error: message,
      code: bodyTooLarge ? "BODY_TOO_LARGE" : err?.code || undefined,
      live: Boolean(err?.live),
    });
  });

  return app;
}
