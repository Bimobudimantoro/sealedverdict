// Canonical hashing and commitment encoding shared by evaluation and verification.
// Nothing in the commitment reveals the document: only hashes and public verdict
// metadata are bound, plus a random salt that blocks dictionary guessing of the
// document hash from the onchain value alone.
import { AbiCoder, keccak256, sha256, toUtf8Bytes, getBytes, hexlify, randomBytes } from "ethers";

export const COMMITMENT_TYPES = [
  "bytes32", // documentHash  sha256(exact UTF-8 bytes of document)
  "string",  // grade         "A" | "B" | "C" | "D"
  "string",  // modelId       canonical model id
  "string",  // completionId  NEAR completion id (or mock id)
  "bytes32", // responseHash  live: response hash from signed payload; mock: sha256(content)
  "string", // signatureKind "provider_tee" | "gateway" | "mock"
  "string", // signingAddress
  "string", // signingAlgo   "ecdsa" | "ed25519" | "mock"
  "bytes32", // salt          random 32 bytes
];

// Scheme v2 appends the human-readable reason so a tampered reason breaks the
// commitment. Scheme v1 receipts (no `scheme` field) stay verifiable.
export const COMMITMENT_TYPES_V2 = [...COMMITMENT_TYPES, "string" /* reason */];
export const COMMITMENT_SCHEMES = ["sv1", "sv2"];

const coder = AbiCoder.defaultAbiCoder();

export function sha256Hex(input) {
  const bytes = typeof input === "string" ? toUtf8Bytes(input) : input;
  return sha256(bytes);
}

export function randomSalt() {
  return hexlify(randomBytes(32));
}

export function assertBytes32(name, value) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`${name} must be a 32-byte hex string`);
  }
  return value.toLowerCase();
}

export function computeCommitment(c) {
  const scheme = c.scheme === "sv2" ? "sv2" : "sv1";
  const base = [
    assertBytes32("documentHash", c.documentHash),
    String(c.grade),
    String(c.modelId),
    String(c.completionId),
    assertBytes32("responseHash", c.responseHash),
    String(c.signatureKind),
    String(c.signingAddress || ""),
    String(c.signingAlgo || ""),
    assertBytes32("salt", c.salt),
  ];
  const encoded =
    scheme === "sv2"
      ? coder.encode(COMMITMENT_TYPES_V2, [...base, String(c.reason ?? "")])
      : coder.encode(COMMITMENT_TYPES, base);
  return keccak256(encoded);
}

// Parse the signed text into its parts.
// provider_tee: <MODEL_ID>:<request_hash>:<response_hash>
// gateway:      <request_hash>:<response_hash>
export function parseSignedText(signedText, signatureKind) {
  if (typeof signedText !== "string") return null;
  const parts = signedText.split(":");
  // Real NEAR AI Cloud signed text (SDK 0.5.0 live response) uses bare 64-hex
  // hashes without a 0x prefix; accept both forms and normalize to 0x.
  const normalizeHash = (s) => {
    if (typeof s !== "string") return null;
    const h = s.replace(/^0x/i, "");
    return /^[0-9a-fA-F]{64}$/.test(h) ? "0x" + h.toLowerCase() : null;
  };
  const pick = (i) => normalizeHash(parts[i]);
  if (signatureKind === "provider_tee") {
    if (parts.length !== 3) return null;
    // MODEL_ID itself contains ':' only if aliased; canonical id "z-ai/glm-5.3-flash" has none.
    const modelId = parts[0];
    const requestHash = pick(1);
    const responseHash = pick(2);
    if (!requestHash || !responseHash) return null;
    return { modelId, requestHash, responseHash };
  }
  if (signatureKind === "gateway") {
    if (parts.length !== 2) return null;
    const requestHash = pick(0);
    const responseHash = pick(1);
    if (!requestHash || !responseHash) return null;
    return { modelId: null, requestHash, responseHash };
  }
  return null;
}

export function bytesEqualHex(a, b) {
  try {
    return hexlify(getBytes(a)).toLowerCase() === hexlify(getBytes(b)).toLowerCase();
  } catch {
    return false;
  }
}
