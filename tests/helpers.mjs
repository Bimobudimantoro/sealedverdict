import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { Wallet } from "ethers";
import { MODEL_ID } from "../backend/src/config.mjs";

export const DOC = "Slip gaji Budi, gaji pokok Rp 15.000.000, NIK 3174012345670001";
export const REQ = "0x" + "aa".repeat(32);
export const RES = "0x" + "bb".repeat(32);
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

export function makeLiveInputs({ algo = "ed25519", kind = "provider_tee", bare = false } = {}) {
  const keys = algo === "ed25519" ? ed25519Keys() : ecdsaKeys();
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
