import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { Wallet } from "ethers";
import { MODEL_ID } from "../backend/src/config.mjs";

export const DOC = "Slip gaji Budi, gaji pokok Rp 15.000.000, NIK 3174012345670001";
export const REQ = "0x" + "aa".repeat(32);
export const RES = "0x" + "bb".repeat(32);
// Test-only Ed25519 keys for the HELPER receipts (not the official NEAR signer).
// They are NOT in the server's pinned signer allowlist, so verification via the
// API must use a test-only pinnedSigners override; the production allowlist is
// the single official ed25519 key 5a0210f2...caff.
export const TEST_SIGNER_ADDRESS = "ab".repeat(32);
export const EVAL = { grade: "B", reason: "Income evidence supports eligibility with minor gaps.", redacted: false };
export const COMPLETION = {
  id: "chatcmpl-test-1",
  choices: [{ message: { content: '{"grade":"B","reason":"x"}' } }],
};

export function ed25519Keys() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const der = publicKey.export({ format: "der", type: "spki" });
  const signingAddress = der.subarray(der.length - 32).toString("hex");
  const sign = (text) => cryptoSign(null, Buffer.from(text, "utf8"), privateKey).toString("hex");
  return { signingAddress, sign };
}

export function ecdsaKeys() {
  const wallet = Wallet.createRandom();
  return { wallet, signingAddress: wallet.address, sign: (text) => wallet.signMessageSync(text) };
}

// Mimics the SDK v0.5.0 verifyResponse() result shape.
export function providerTeeResult({ signingAlgo, signingAddress, signedText, signature }) {
  return {
    id: COMPLETION.id,
    completionId: COMPLETION.id,
    signatureKind: "provider_tee",
    signature: { kind: "provider_tee", signer: { signingAlgo, signingAddress }, signedText, signature },
    attestations: [{ signer: { signingAlgo, signingAddress } }],
    attestation: { signer: { signingAlgo, signingAddress } },
  };
}

export function gatewayResult({ signingAlgo, signingAddress, signedText, signature }) {
  return {
    id: COMPLETION.id,
    completionId: COMPLETION.id,
    signatureKind: "gateway",
    signature: { kind: "gateway", signer: { signingAlgo, signingAddress }, signedText, signature },
    attestation: { signer: { signingAlgo, signingAddress } },
  };
}

// Official pinned provider_tee ed25519 signer for z-ai/glm-5.3-flash.
// Source: NEAR AI Cloud public attestation report, model_attestations[].ohttp_attestation.signing_key.
// (Same value as model_attestations[].signing_address for the ed25519 ed25519 report.)
export const OFFICIAL_MODEL_SIGNER = "5a0210f2442c79355784f9de021985429561da5bacc3a4424b01ac52b7e0caff";
export const PINNED_TEST_SIGNERS = [
  { model: MODEL_ID, signatureKind: "provider_tee", signingAlgo: "ed25519", signingAddress: OFFICIAL_MODEL_SIGNER },
];

// Test-only Ed25519 key that PRETENDS to be the pinned official signer: its
// address equals the allowlisted one, but the signature comes from a key the
// attacker controls (so signature_valid must fail while signer_official passes).
export function impostorEd25519Keys(claimedAddress = OFFICIAL_MODEL_SIGNER) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const sign = (text) => cryptoSign(null, Buffer.from(text, "utf8"), privateKey).toString("hex");
  return { signingAddress: claimedAddress, sign, realPublicKey: publicKey.export({ format: "der", type: "spki" }).toString("hex") };
}

export function makeLiveInputs({ algo = "ed25519", kind = "provider_tee", bare = false, keys = null } = {}) {
  keys = keys || (algo === "ed25519" ? ed25519Keys() : ecdsaKeys());
  // Real NEAR bare-hex signed text has no 0x prefixes (observed on live provider_tee receipt).
  const req = bare ? REQ.slice(2) : REQ;
  const res = bare ? RES.slice(2) : RES;
  const signedText = kind === "provider_tee" ? `${MODEL_ID}:${req}:${res}` : `${req}:${res}`;
  const signature = keys.sign(signedText);
  const result =
    kind === "provider_tee"
      ? providerTeeResult({ signingAlgo: algo, signingAddress: keys.signingAddress, signedText, signature })
      : gatewayResult({ signingAlgo: algo, signingAddress: keys.signingAddress, signedText, signature });
  return { keys, signedText, signature, result };
}
