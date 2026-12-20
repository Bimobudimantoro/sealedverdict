// Receipt sharing for verifier links. The receipt travels in the URL fragment
// ("#/verify?r=sv1.<base64url>") which browsers never send to the server, so
// the verifier page can check it from a shared link without server storage.
const PREFIX = "sv1.";

export function encodeReceiptFragment(receipt) {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    throw new Error("Receipt must be an object");
  }
  const json = JSON.stringify(receipt);
  return PREFIX + Buffer.from(json, "utf8").toString("base64url");
}

export function decodeReceiptFragment(fragment) {
  if (typeof fragment !== "string" || fragment.length === 0) {
    throw new Error("Empty receipt fragment");
  }
  if (fragment.length > 20000) {
    throw new Error("Receipt fragment too large");
  }
  let raw = fragment.trim();
  if (raw.startsWith("#")) raw = raw.slice(1);
  if (raw.startsWith("/")) raw = raw.slice(1);
  if (raw.startsWith("verify?r=")) raw = raw.slice("verify?r=".length);
  if (raw.startsWith("r=")) raw = raw.slice(2);
  if (!raw.startsWith(PREFIX)) {
    throw new Error("Unsupported receipt link version (expected sv1.)");
  }
  const body = raw.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) {
    throw new Error("Receipt link is not valid base64url");
  }
  let json;
  try {
    json = Buffer.from(body, "base64url").toString("utf8");
  } catch {
    throw new Error("Receipt link could not be decoded");
  }
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Receipt link does not contain JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Receipt link does not contain a receipt object");
  }
  return parsed;
}

// Fields the verifier needs. Dropping presentation-only fields (attestation
// summary, usage, limitations, service) keeps the shared link practical.
export const LINK_RECEIPT_FIELDS = [
  "version",
  "scheme",
  "mode",
  "model",
  "completionId",
  "signatureKind",
  "signingAlgo",
  "signingAddress",
  "signedText",
  "signature",
  "responseHash",
  "requestHash",
  "grade",
  "reason",
  "redactionApplied",
  "documentHash",
  "salt",
  "createdAt",
  "commitment",
  "registration",
];

export function compactReceipt(receipt) {
  const out = {};
  for (const key of LINK_RECEIPT_FIELDS) {
    if (receipt[key] !== undefined && receipt[key] !== null) out[key] = receipt[key];
  }
  return out;
}

export function buildShareUrl(origin, receipt) {
  return `${String(origin).replace(/\/+$/, "")}/#/verify?r=${encodeReceiptFragment(compactReceipt(receipt))}`;
}
