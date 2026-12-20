// Express app for SealedVerdict backend relay.
// The relay evaluates a document, keeps the signed receipt, and talks to BNB
// testnet. It never logs or stores raw documents; only hashes leave this layer.
import express from "express";
import {
  MODEL_ID,
  FRONTEND_DIR,
  BSC_TESTNET_CHAIN_ID,
  getMode,
  getRegistryAddress,
  getRelayerKey,
} from "./config.mjs";
import { evaluateDocument } from "./evaluator.mjs";
import { verifyReceiptOffline } from "./receipt-verify.mjs";
import { computeCommitment, parseSignedText } from "./commitment.mjs";
import { defaultStore } from "./store.mjs";
import { registerOnchain, readOnchainCommitment, buildRegisterTx } from "./chain.mjs";
import { createRateLimiter } from "./ratelimit.mjs";
import { SAMPLES } from "./samples.mjs";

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
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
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
      const offline = verifyReceiptOffline(receipt, { documentText: document });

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

      const envRegistry = getRegistryAddress(env);
      const registryAddress =
        typeof req.body?.registryAddress === "string" && /^0x[0-9a-fA-F]{40}$/.test(req.body.registryAddress)
          ? req.body.registryAddress
          : envRegistry || null;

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

      let verdict = "MISMATCH";
      if (offline.mode === "mock") verdict = "MOCK_NOT_ATTESTED";
      else if (!offline.verified) verdict = "MISMATCH";
      else if (!commitmentMatchesClaim) verdict = "MISMATCH";
      else if (onchain.status === "MISMATCH" || onchain.status === "NOT_REGISTERED") verdict = "MISMATCH";
      else verdict = "VERIFIED";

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
        attachment,
        notes: [
          "Verifier does not display or store the document. If supplied, it is hashed in memory only.",
          "Mock receipts are labeled MOCK and are never attested TEE inference.",
          "Offline signature validity proves the signer signed signedText. It does not prove the document is genuine.",
        ],
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/receipts/:commitment", (req, res) => {
    const receipt = store.getReceipt(String(req.params.commitment || "").toLowerCase());
    if (!receipt) return res.status(404).json({ error: "Receipt not found" });
    res.json({ receipt });
  });

  app.use(express.static(FRONTEND_DIR, { index: "index.html", extensions: ["html"] }));

  // Error handler: never echo request body or secrets.
  app.use((err, _req, res, _next) => {
    const bodyTooLarge = err?.type === "entity.too.large";
    const status = bodyTooLarge ? 413 : Number(err?.status) || 500;
    const message = bodyTooLarge
      ? "Request body too large. Max JSON body is 256 KB; max document is 200,000 characters."
      : String(err?.message || "Internal error").slice(0, 300);
    res.status(status).json({
      error: message,
      code: bodyTooLarge ? "BODY_TOO_LARGE" : err?.code || undefined,
      live: Boolean(err?.live),
    });
  });

  return app;
}
