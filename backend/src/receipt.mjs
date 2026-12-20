// Receipt construction and normalization of the NEAR SDK verifyResponse() result.
// NEAR response records expire after 60 minutes, so SealedVerdict stores its own
// receipt copy (signed text, signature, signer, hashes) and can be checked offline.
import { MODEL_ID, estimateCostUsd } from "./config.mjs";
import { sha256Hex, computeCommitment, parseSignedText } from "./commitment.mjs";

export const LIMITATIONS = [
  "A fake or altered document is not detected. The grade reflects only what was submitted to the model.",
  "This is not an official credit score or any official eligibility decision. The grade comes from an AI model.",
  "Mock mode receipts are labeled MOCK and are not attested TEE inference.",
  "The receipt proves what the signer signed (signed text). It does not prove the backend behaved honestly before signing.",
];

function signerSummary(v) {
  const out = { gatewaySigner: null, modelSigners: [] };
  try {
    // For gateway receipts the single attestation is the verified gateway.
    // For provider_tee receipts it is a verified model report (deprecated alias of attestations[0]).
    if (v?.signatureKind === "gateway") {
      const g = v?.attestation?.signer || v?.attestation?.report?.signer;
      if (g) out.gatewaySigner = { signingAlgo: g.signingAlgo, signingAddress: g.signingAddress };
    }
    const models = Array.isArray(v?.attestations)
      ? v.attestations
      : v?.attestation && v.signatureKind === "provider_tee"
        ? [v.attestation]
        : [];
    out.modelSigners = models.map((m) => {
      const s = m?.signer || m?.report?.signer || {};
      return { signingAlgo: s.signingAlgo || null, signingAddress: s.signingAddress || null };
    });
  } catch {
    // summary only; verification itself already happened inside the SDK
  }
  return out;
}

// Flatten the SDK verifyResponse() result into receipt signature fields.
// SDK shape (v0.5.0):
// { id, completionId, signatureKind, signature: { kind, signer: { signingAlgo, signingAddress }, signedText, signature }, attestations?, attestation }
export function normalizeSdkVerification(result) {
  const sig = result?.signature || {};
  const signer = sig.signer || {};
  const signatureKind = result?.signatureKind || sig.kind || "";
  return {
    completionId: result?.id || result?.completionId || "",
    signatureKind,
    signedText: sig.signedText || "",
    signature: sig.signature || "",
    signingAlgo: signer.signingAlgo || "",
    signingAddress: signer.signingAddress || "",
    attestation: signerSummary(result),
  };
}

// Build the public receipt for a live (SDK verified) evaluation.
export function buildLiveReceipt({ evaluation, completion, verification, documentText, salt, createdAt, usage = null }) {
  const v = normalizeSdkVerification(verification);
  const parsedSigned = parseSignedText(v.signedText, v.signatureKind);
  const content = completion?.choices?.[0]?.message?.content ?? "";
  const responseHash = parsedSigned ? parsedSigned.responseHash : sha256Hex(content);
  // For provider_tee the signed payload carries the canonical model id; trust it only after offline checks.
  const model = MODEL_ID;

  const receipt = {
    version: 1,
    scheme: "sv2",
    mode: "live",
    service: "SealedVerdict",
    model,
    completionId: v.completionId,
    signatureKind: v.signatureKind,
    signingAlgo: v.signingAlgo,
    signingAddress: v.signingAddress,
    signedText: v.signedText,
    signature: v.signature,
    responseHash,
    requestHash: parsedSigned?.requestHash || null,
    grade: evaluation.grade,
    reason: evaluation.reason,
    redactionApplied: Boolean(evaluation.redacted),
    documentHash: sha256Hex(documentText),
    salt,
    createdAt,
    sdkVerified: true,
    usage: usage || null,
    costEstimateUsd: estimateCostUsd(usage || null),
    attestation: v.attestation,
    limitations: LIMITATIONS,
  };
  receipt.commitment = computeCommitment(receipt);
  return receipt;
}

// Build a MOCK receipt. Explicitly labeled mock everywhere; no fake signature.
export function buildMockReceipt({ evaluation, completionId, content, documentText, salt, createdAt }) {
  const receipt = {
    version: 1,
    scheme: "sv2",
    mode: "mock",
    service: "SealedVerdict",
    model: MODEL_ID,
    completionId,
    signatureKind: "mock",
    signingAlgo: "mock",
    signingAddress: "",
    signedText: `MOCK:${completionId}:no-tee-signature`,
    signature: "",
    responseHash: sha256Hex(content || ""),
    requestHash: null,
    grade: evaluation.grade,
    reason: evaluation.reason,
    redactionApplied: Boolean(evaluation.redacted),
    documentHash: sha256Hex(documentText),
    salt,
    createdAt,
    sdkVerified: false,
    usage: null,
    costEstimateUsd: null,
    attestation: null,
    limitations: LIMITATIONS,
  };
  receipt.commitment = computeCommitment(receipt);
  return receipt;
}
