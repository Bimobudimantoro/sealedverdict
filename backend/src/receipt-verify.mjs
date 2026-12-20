// Offline receipt verification. No NEAR API call and no API key needed.
// Checks:
//  1. receipt shape
//  2. live mode (MOCK receipts can never pass as attested)
//  3. signature over signedText matches signingAddress (ecdsa / ed25519)
//  4. signedText shape matches signatureKind; provider_tee binds canonical model id
//  5. responseHash in receipt equals the signed response hash
//  6. commitment recomputes from receipt fields
//  7. optional: sha256(documentText) equals receipt document hash
import { verify as cryptoVerify, createPublicKey } from "node:crypto";
import { verifyMessage } from "ethers";
import { MODEL_ID } from "./config.mjs";
import { sha256Hex, computeCommitment, parseSignedText } from "./commitment.mjs";
import { isOfficialSigner, PINNED_SIGNERS, PINNED_SIGNERS_SOURCE } from "./pinned-signers.mjs";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function strip0x(hex) {
  return String(hex || "").replace(/^0x/i, "");
}

export function isValidEcdsaSignature(signedText, signature, signingAddress) {
  try {
    const recovered = verifyMessage(signedText, signature);
    return recovered.toLowerCase() === String(signingAddress).toLowerCase();
  } catch {
    return false;
  }
}

export function isValidEd25519Signature(signedText, signature, signingAddress) {
  try {
    const pub = Buffer.from(strip0x(signingAddress), "hex");
    const sig = Buffer.from(strip0x(signature), "hex");
    if (pub.length !== 32 || sig.length !== 64) return false;
    // Wrap raw public key bytes in SPKI DER.
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, pub]), format: "der", type: "spki" });
    return cryptoVerify(null, Buffer.from(signedText, "utf8"), key, sig);
  } catch {
    return false;
  }
}

export function verifyReceiptOffline(receipt, { documentText = null, pinnedSigners = PINNED_SIGNERS } = {}) {
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    add("receipt_shape", false, "Receipt is not an object");
    return { verified: false, mode: "unknown", signatureKind: "unknown", checks };
  }

  const r = receipt;
  const required = [
    "mode",
    "model",
    "completionId",
    "signatureKind",
    "signedText",
    "grade",
    "documentHash",
    "salt",
    "commitment",
    "signature",
    "signingAddress",
    "signingAlgo",
  ];
  const missing = required.filter((k) => typeof r[k] !== "string" || r[k].length === 0);
  add("receipt_shape", missing.length === 0, missing.length ? `Missing fields: ${missing.join(", ")}` : "Required fields present");

  const isMock = r.mode === "mock";
  add("mode_live", r.mode === "live", isMock ? "MOCK receipt: no TEE inference, not attested" : `mode=${r.mode}`);

  const kindAllowed = r.signatureKind === "provider_tee" || r.signatureKind === "gateway";
  add("signature_kind", kindAllowed, `signatureKind=${r.signatureKind}`);

  const parsed = parseSignedText(r.signedText, r.signatureKind);
  add(
    "signed_text_shape",
    Boolean(parsed),
    parsed ? "signedText matches signatureKind format" : "signedText does not match signatureKind format",
  );

  if (r.signatureKind === "provider_tee") {
    add(
      "signed_text_model",
      parsed?.modelId === MODEL_ID && r.model === MODEL_ID,
      `signed model=${parsed?.modelId ?? "unparsed"}, receipt model=${r.model}`,
    );
  }

  let sigOk = false;
  let sigDetail = "Not checked";
  if (!isMock && kindAllowed) {
    if (r.signingAlgo === "ecdsa") {
      sigOk = isValidEcdsaSignature(r.signedText, r.signature, r.signingAddress);
      sigDetail = sigOk ? "ECDSA signature recovers to signingAddress" : "ECDSA signature does not match signingAddress";
    } else if (r.signingAlgo === "ed25519") {
      sigOk = isValidEd25519Signature(r.signedText, r.signature, r.signingAddress);
      sigDetail = sigOk ? "Ed25519 signature valid for signingAddress public key" : "Ed25519 signature does not match signingAddress";
    } else {
      sigDetail = `Unsupported signingAlgo: ${r.signingAlgo}`;
    }
  } else {
    sigDetail = isMock ? "MOCK receipt has no signature" : "Signature kind not accepted";
  }
  add("signature_valid", sigOk, sigDetail);

  // Signer pinning: a valid signature from a self-made key is not enough.
  // The signer must be on the server's pinned allowlist of official NEAR
  // signers for this model (source: public NEAR AI Cloud attestation report).
  const signerOk =
    !isMock &&
    isOfficialSigner(
      { signatureKind: r.signatureKind, signingAlgo: r.signingAlgo, signingAddress: r.signingAddress, model: r.model },
      pinnedSigners,
    );
  add(
    "signer_official",
    signerOk,
    isMock
      ? "MOCK receipt has no official signer"
      : signerOk
        ? `Signer is pinned official NEAR signer (${PINNED_SIGNERS_SOURCE})`
        : `Signer ${r.signingAlgo || "?"}:${r.signingAddress || "(none)"} for ${r.signatureKind || "?"} is not in the pinned official signer allowlist`,
  );

  const responseHashOk = Boolean(parsed) && parsed.responseHash === String(r.responseHash || "").toLowerCase();
  add("response_hash_matches", responseHashOk, responseHashOk ? "responseHash equals signed response hash" : "responseHash differs from signed text");

  let commitmentOk = false;
  try {
    commitmentOk = computeCommitment(r) === r.commitment;
  } catch {
    commitmentOk = false;
  }
  add("commitment_recomputed", commitmentOk, commitmentOk ? "Commitment recomputes from receipt fields" : "Commitment does not match receipt fields");

  if (typeof documentText === "string") {
    const docOk = sha256Hex(documentText) === String(r.documentHash || "").toLowerCase();
    add("document_hash_matches", docOk, docOk ? "sha256(document) equals receipt documentHash" : "sha256(document) differs from receipt documentHash");
  } else {
    add("document_hash_matches", true, "SKIPPED: no document supplied; document binding not checked");
  }

  const verified = checks.every((c) => c.ok);
  return { verified, mode: r.mode, signatureKind: r.signatureKind, checks };
}
