// Pinned official signer allowlist for the graded model.
// Source: public NEAR AI Cloud attestation report, verified 2026-12-21:
//   https://cloud-api.near.ai/v1/attestation/report?model=z-ai/glm-5.3-flash&provider=near&signing_algo=ed25519
// The live provider_tee receipt is signed (ed25519) by the key reported at
// model_attestations[].ohttp_attestation.signing_key = 5a0210f2...caff.
// Only that signer is pinned. Gateway signers and other model keys are NOT
// accepted: a receipt signed by any unknown key fails signer_official.
// Rotation: refresh this allowlist from the attestation report; never accept
// a signer supplied by the receipt or by the request being verified.
export const PINNED_SIGNERS_SOURCE =
  "NEAR AI Cloud public attestation report /v1/attestation/report?model=z-ai/glm-5.3-flash&provider=near&signing_algo=ed25519 -> model_attestations[].ohttp_attestation.signing_key";
export const PINNED_SIGNERS_FETCHED_AT = "2026-12-21T00:00:00Z";
export const PINNED_MODEL_ID = "z-ai/glm-5.3-flash";

export const PINNED_SIGNERS = [
  {
    model: PINNED_MODEL_ID,
    signatureKind: "provider_tee",
    signingAlgo: "ed25519",
    signingAddress: "5a0210f2442c79355784f9de021985429561da5bacc3a4424b01ac52b7e0caff",
  },
];

function normAddress(address) {
  return String(address || "").trim().toLowerCase().replace(/^0x/, "");
}

// Exact match on model, signature kind, algorithm and signer key.
export function isOfficialSigner(input, pinnedSigners = PINNED_SIGNERS) {
  if (!input || typeof input !== "object" || !Array.isArray(pinnedSigners)) return false;
  const { signatureKind, signingAlgo, signingAddress, model } = input;
  const addr = normAddress(signingAddress);
  if (!addr) return false;
  return pinnedSigners.some(
    (p) =>
      p.signatureKind === signatureKind &&
      p.signingAlgo === signingAlgo &&
      p.model === model &&
      normAddress(p.signingAddress) === addr,
  );
}
