// Client-side receipt link encoding, mirroring backend/src/share.mjs.
// The verifier URL carries the receipt in the fragment, which is never sent to the server.
const PREFIX = "sv1.";

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeReceiptFragment(receipt) {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) throw new Error("Receipt must be an object");
  return PREFIX + bytesToBase64Url(new TextEncoder().encode(JSON.stringify(receipt)));
}

function decodeReceiptFragment(fragment) {
  let raw = String(fragment || "").trim();
  if (raw.startsWith("#")) raw = raw.slice(1);
  if (raw.startsWith("/")) raw = raw.slice(1);
  if (raw.startsWith("verify?r=")) raw = raw.slice("verify?r=".length);
  if (raw.startsWith("r=")) raw = raw.slice(2);
  if (!raw.startsWith(PREFIX)) throw new Error("Unsupported receipt link version (expected sv1.)");
  const body = raw.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) throw new Error("Receipt link is not valid base64url");
  let json;
  try {
    json = new TextDecoder().decode(base64UrlToBytes(body));
  } catch {
    throw new Error("Receipt link could not be decoded");
  }
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Receipt link does not contain JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Receipt link does not contain a receipt object");
  return parsed;
}

const LINK_RECEIPT_FIELDS = [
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

function compactReceipt(receipt) {
  const out = {};
  for (const key of LINK_RECEIPT_FIELDS) {
    if (receipt[key] !== undefined && receipt[key] !== null) out[key] = receipt[key];
  }
  return out;
}

function buildShareUrl(origin, receipt) {
  return `${String(origin).replace(/\/+$/, "")}/#/verify?r=${encodeReceiptFragment(compactReceipt(receipt))}`;
}
