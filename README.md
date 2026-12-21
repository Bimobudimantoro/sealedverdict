# SealedVerdict

<img src="frontend/assets/sealedverdict-logo.png" alt="SealedVerdict logo" width="120" height="120" />

## Prove the verdict. Never expose the evidence.

![BNB Privacy Hackathon](https://img.shields.io/badge/BNB_Privacy_Hackathon-NEAR_track-2f6bff) ![Live demo](https://img.shields.io/badge/demo-live-3fae72) ![BNB testnet](https://img.shields.io/badge/BNB_testnet-chain_97-d9a514) ![Tests](https://img.shields.io/badge/tests-89_backend_%2B_8_contracts-3fae72)

**[Try the live demo](https://sealedverdict.onrender.com/)** · **[Open the public verifier](https://sealedverdict.onrender.com/#/verify)** · **[CommitmentRegistry on BscScan](https://testnet.bscscan.com/address/0xbBC4136Cab2E17f985332b9572056F7F635b11B7)**

![How SealedVerdict works](frontend/assets/architecture.svg)

> Proving you qualify should not mean handing over your salary slip, your ID, and your bank statement. SealedVerdict returns the verdict and a signed proof, while the document itself stays sealed.

## The five exhibits

| Exhibit | What happens | What leaves |
| --- | --- | --- |
| **01 · Sealed document** | You pick a sample or paste a sensitive document | Nothing yet |
| **02 · NEAR TEE** | `z-ai/glm-5.3-flash` grades it inside NEAR AI Private Inference | Grade A to D, short reason |
| **03 · Grade + receipt** | The TEE signs the verdict, `provider_tee`, ed25519 | Signed receipt, usage, cost |
| **04 · Commitment on BNB** | Only a hash commitment is recorded on BNB testnet | Hash, grade, model, timestamp |
| **05 · Public verifier** | Anyone checks 11 checks plus the on-chain record | `VERIFIED` or `MISMATCH` |

## Why it is hard to fake

- **Pinned official signer.** A receipt signed by your own key fails `signer_official`, even if its signature is internally valid.
- **Tamper-evident.** Change one character of the grade and the commitment no longer recomputes. Verdict: `MISMATCH`.
- **Honest states.** Unregistered is `NOT_REGISTERED`, mock is `MOCK_NOT_ATTESTED`, and `VERIFIED` requires an on-chain `MATCH` at the official registry. Nothing weaker passes.
- **No silent fallback.** If live inference fails, the API errors. It never quietly downgrades to mock.
- **Cheap enough to use.** One live verdict costs about **0.0002 USD** in inference.

## Try it in one minute

1. Open the [live demo](https://sealedverdict.onrender.com/).
2. Click **Strong eligibility**, then **Evaluate in NEAR TEE**.
3. Read the grade and receipt, then **Record commitment on BNB testnet**.
4. Open the shareable verifier link. It decodes in your browser and checks automatically.
5. Edit the grade in the receipt and verify again. Watch it fail.

## Trust limits, stated plainly

| SealedVerdict proves | SealedVerdict does not prove |
| --- | --- |
| The pinned NEAR TEE signer signed this verdict | That the source document was genuine |
| The receipt matches the on-chain commitment | An official credit score or eligibility decision |
| The document hash binding, if you hold the document | Anything about a document you cannot produce |

The backend sees document text in memory during evaluation. It does not write it to disk, log it, or return it. No document, document hash, salt, or personal data ever goes on chain.

## Roadmap

- **Mode B:** secret negotiation boundary, same attested judgment engine.
- **Mode C:** private merchant checkout, roadmap only.

## Live proof on BNB testnet (chainId 97)

Contract deployed and used with the owner's testnet key. No key is printed, stored in the repo, or sent to the browser.

| Item | Value |
| --- | --- |
| Contract | `CommitmentRegistry` at `0xbBC4136Cab2E17f985332b9572056F7F635b11B7` |
| Contract explorer | https://testnet.bscscan.com/address/0xbBC4136Cab2E17f985332b9572056F7F635b11B7 |
| Deploy tx | `0xd795b799f3a2ae1da14514d39d6a349854fa58ce261debe7026f4ebbbec99298` (block 149591905, gasUsed 957625) |
| Deploy explorer | https://testnet.bscscan.com/tx/0xd795b799f3a2ae1da14514d39d6a349854fa58ce261debe7026f4ebbbec99298 |
| Register tx 1 (grade C) | `0xccb520c359f01f8d20bddee217c16a5f16d320438917aa2728b2ca16289e9531` (block 149592493, gasUsed 163428) |
| Register tx 1 explorer | https://testnet.bscscan.com/tx/0xccb520c359f01f8d20bddee217c16a5f16d320438917aa2728b2ca16289e9531 |
| Register tx 2 (grade A) | `0x163b10dc464137cf83f5e67d68e40569bb0c377b5ce6c3afd7c0fef45c208380` (block 149629902, gasUsed 146288) |
| Register tx 2 explorer | https://testnet.bscscan.com/tx/0x163b10dc464137cf83f5e67d68e40569bb0c377b5ce6c3afd7c0fef45c208380 |
| `totalCommitments()` | `3` |

Commitments recorded onchain (all model `z-ai/glm-5.3-flash`, creator `0x5e692109872C0f2ad4C6575890af5c505e6274ab`):

- `0xa63d95d820599303109c4798f1ef04490d465ffb6def3e5d12fe2fb661e82e16` â€” grade `A` â€” live demo receipt (strong sample, `provider_tee`)
- `0xd461b2e33cb93a8b9eafba62e72582410887f4a540dda45b24e82a2bf851f380` â€” grade `A` â€” live demo receipt (`provider_tee`)
- `0x0a95746ab62dfc1ad2e43842caa683f6159dfd68388f8c4458c3192e252b75e0` â€” grade `C` â€” live receipt from the phase 1 smoke test (`provider_tee`)

Verification evidence:

- `getCommitment` on the testnet contract returns the same commitment hash, grade and model id as the receipts (checked directly with `eth_call`).
- `POST /api/verify` on the phase-1 receipt returns `VERIFIED`, `onchain.status: MATCH`, `gradeMatches: true`, `modelMatches: true`, 10 checks PASS (including `signer_official`), `document_hash_matches` SKIPPED (no document supplied).
- The public verifier page opened from the shareable link of the grade-A demo receipt shows `VERIFIED`, every check PASS, `Status MATCH`, grade `A`, model `z-ai/glm-5.3-flash`, creator `0x5e692109872C0f2ad4C6575890af5c505e6274ab`, and the register tx `0x163b...8380` with an explorer link. Changing the grade in the URL-encoded receipt to `B` flips the same page to `MISMATCH` with `commitment_recomputed` and `commitment_matches_claim` failing.

### Live NEAR AI inference

- Endpoint `https://cloud-api.near.ai/v1`, model `z-ai/glm-5.3-flash`, E2EE Chat Completions through `@nearai/inference-sdk` 0.5.0.
- The SDK verifies gateway and model attestation before the prompt; `verifyResponse()` verifies the signed response after it.
- Real receipts came back with `signatureKind: "provider_tee"`, `signingAlgo: "ed25519"`, signing address `5a0210f2442c79355784f9de021985429561da5bacc3a4424b01ac52b7e0caff`. That is the strongest proof kind: the model-side TEE signer signed `<model>:<request_hash>:<response_hash>`.
- `max_tokens: 1500`. Reasoning tokens consume roughly 500 tokens per call, so a 300â€“400 cap truncates the JSON answer and is never used.
- The JSON verdict is parsed strictly: `grade` must be exactly `A`, `B`, `C`, or `D`. Any digit in the reason, or any numeric token from the document, replaces the reason with a fixed generic sentence for that grade (`redactionApplied: true`).
- Token usage and an estimated cost ($0.08 per 1M prompt tokens, $0.50 per 1M completion tokens) are stored in the receipt and shown in the UI.

## How it works

```
Browser (3 screens in one page)          Relay (Node + Express)                 NEAR AI Cloud           BNB testnet 97
â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€        â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€         â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€          â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
pick sample / paste document  â”€â”€â”€â”€â”€â”€â”€â–¶  POST /api/evaluate
  document stays in memory only           SDK attestation + E2EE  â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â–¶ TEE model
                                           verifyResponse()
                                           strict JSON grade + reason
                                           receipt (signedText, signature,
                                           signer, hashes, usage, cost, salt)
  â—€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€     grade, reason, usage, cost, receipt
click "Record commitment"     â”€â”€â”€â”€â”€â”€â”€â–¶  POST /api/commitments
                                           registerCommitment(hash,grade,model) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â–¶ CommitmentRegistry
  â—€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€     tx hash, block, gas, explorer link
shareable link (#/verify?r=sv1.â€¦) â”€â”€â”€â”€â”€â–¶ public verifier (browser decodes fragment)
                                           POST /api/verify: offline signature +  â—€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ eth_call getCommitment
                                           commitment recompute + onchain lookup
  â—€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€     VERIFIED / MISMATCH + per-check detail
```

### Commitment

```
commitment = keccak256(abi.encode(
  bytes32 documentHash,   // sha256(exact UTF-8 bytes of the document)
  string  grade,          // "A" | "B" | "C" | "D"
  string  modelId,        // "z-ai/glm-5.3-flash"
  string  completionId,
  bytes32 responseHash,   // response hash from the signed payload (mock: sha256(content))
  string  signatureKind,  // "provider_tee" | "gateway" | "mock"
  string  signingAddress,
  string  signingAlgo,
  bytes32 salt,           // random 32 bytes, blocks guessing the document hash from the chain
  string  reason          // scheme sv2 only
))
```

Receipts built by the current code use scheme `sv2`, which also binds the reason. Receipts from phase 1 and 2 have no `scheme` field and are verified with the original scheme (`sv1`, without the reason). The two onchain commitments from phase 2 (`0x0a95â€¦`) and the earlier demo (`0xd461â€¦`) are `sv1`; the newest (`0xa63dâ€¦`) is `sv2`.

Onchain storage holds only: commitment hash, grade, model id, timestamp, sender address. No document, no document hash, no salt, no personal data.

### Contract

`contracts/contracts/CommitmentRegistry.sol` â€” ownerless, permissionless:

- `registerCommitment(bytes32 commitmentHash, string grade, string modelId)` â€” grade must be `A`, `B`, `C`, or `D`; model id non-empty; hash non-zero; no duplicates. Stores `{commitmentHash, grade, modelId, timestamp: block.timestamp, creator: msg.sender}`.
- Emits `CommitmentRegistered(commitmentHash indexed, creator indexed, grade, modelId, timestamp)`.
- Views: `getCommitment(bytes32)`, `isRegistered(bytes32)`, `totalCommitments()`.

Deploy is testnet-only in code: `contracts/scripts/deploy-testnet.mjs` refuses any chainId other than 97 and writes `contracts/deployments/bsc-testnet.json`.

### Verifier checks

Offline (no API key, no NEAR call):

- `receipt_shape` â€” required fields exist.
- `mode_live` â€” MOCK receipts fail here.
- `signature_kind` â€” only `provider_tee` or `gateway`.
- `signed_text_shape` â€” signed text matches the format for its kind (bare hex or `0x` hex).
- `signed_text_model` â€” for `provider_tee`, signed model equals the receipt model.
- `signature_valid` â€” ECDSA via EIP-191 recovery, or Ed25519 against `signingAddress` as public key.
- `signer_official` â€” the signer must be on the server's pinned allowlist of official NEAR AI Cloud signers for `z-ai/glm-5.3-flash` (see "Pinned signer" below). A self-signed receipt made with an attacker's own key fails here even when `signature_valid` passes.
- `response_hash_matches` â€” receipt response hash equals the hash inside the signed text.
- `commitment_recomputed` â€” commitment recomputes from receipt fields (scheme-aware).
- `document_hash_matches` â€” if a document is supplied, `sha256(document)` must equal `documentHash`; otherwise reported as SKIPPED. The document is hashed in memory, never echoed, stored, or rendered, and the verifier UI clears the field after checking.
- `commitment_matches_claim` â€” recomputed commitment equals the receipt's commitment.
- Onchain lookup `eth_call getCommitment(commitment)` on chain 97, always against the official registry address from server configuration (`contracts/deployments/bsc-testnet.json` or `REGISTRY_ADDRESS`). A `registryAddress` sent in the verify request or typed into a page is ignored. Status: `MATCH`, `MISMATCH`, `NOT_REGISTERED`, or `SKIPPED` when no registry is configured.

Verdict rules:

| Condition | Verdict |
| --- | --- |
| Mock receipt | `MOCK_NOT_ATTESTED` |
| Any offline check fails (shape, mode, signature, pinned signer, hashes, commitment) | `MISMATCH` |
| Offline checks pass, commitment valid, onchain status `NOT_REGISTERED` | `NOT_REGISTERED` |
| Offline checks pass, onchain status `SKIPPED` (no registry configured) | `MISMATCH` (never `VERIFIED`) |
| Offline checks pass, onchain status `MATCH` | `VERIFIED` |
| Offline checks pass, onchain status `MISMATCH` | `MISMATCH` |

`VERIFIED` requires every offline check to pass and an onchain `MATCH` at the official registry. Nothing weaker produces `VERIFIED`.

### Pinned signer

Signature validity alone is not enough: anyone can generate a key pair, sign a fake receipt, and produce a self-consistent commitment. The verifier therefore pins the signer.

- Allowlist file: `backend/src/pinned-signers.mjs`. It holds exactly one entry for `z-ai/glm-5.3-flash`: `provider_tee`, `ed25519`, signer `5a0210f2442c79355784f9de021985429561da5bacc3a4424b01ac52b7e0caff`.
- Source, verified 2026-12-21 from the public NEAR AI Cloud attestation report: `https://cloud-api.near.ai/v1/attestation/report?model=z-ai/glm-5.3-flash&provider=near&signing_algo=ed25519`. The key is at `model_attestations[].ohttp_attestation.signing_key` (the same ed25519 key is also `model_attestations[].signing_address` in that report). It is the key that signed our live receipts.
- Other keys from other reports are deliberately not allowlisted: the ECDSA model key `0x3b753b4406613c5e70ae640508632b600424fa0c`, gateway keys, and any other signer. A receipt must match model, signature kind, algorithm and signer key exactly.
- A self-signed receipt from an attacker key fails `signer_official`. A receipt that claims the official address string but is signed by a different key fails `signature_valid`. Both end in `MISMATCH`.
- Rotation: refresh the allowlist from the attestation report. Never accept a signer supplied by the receipt or by the request being verified.

## Trust limits (stated honestly)

- **A fake or altered document is not detected.** The grade reflects only what was submitted to the model.
- **Not an official credit score or official eligibility decision.** The grade is produced by an AI model.
- **A self-made signer is not accepted.** The verifier only accepts the pinned official NEAR signer for `z-ai/glm-5.3-flash` (ed25519 `5a0210f2â€¦caff`). A receipt from an unknown key is `MISMATCH` even if its signature is internally valid. The pin is a static allowlist: if NEAR rotates the model key, the allowlist must be updated from the attestation report, otherwise genuine new receipts fail until then.
- **The registry contract is fixed by the server.** A `registryAddress` in the verify request is ignored. `VERIFIED` is only returned on an onchain `MATCH` at the official registry (`0xbBC4136Cab2E17f985332b9572056F7F635b11B7`); unregistered receipts are `NOT_REGISTERED`, and an unconfigured registry is never `VERIFIED`.
- **Offline verification proves the pinned signer signed `signedText`**, and that the receipt fields match the recorded commitment. It does not re-prove the raw request and response bytes against the live NEAR API; the SDK keeps those bytes internal and NEAR records expire after 60 minutes.
- **The receipt binds the document only through its salted hash.** A verifier who is given the original document can check the hash; without the document, the binding is a hash commitment.
- **The backend sees the document text in memory during evaluation.** It does not write it to disk, log it, or return it. In MOCK mode nothing leaves the machine.
- **The onchain creator is the relayer/testnet wallet**, not the TEE signer. The TEE signing key is bound inside the commitment (`signingAddress`), and the register event records the wallet that paid for the transaction.
- **The document hash and salt live in the receipt, not onchain.** The stored receipt endpoint `GET /api/receipts/:commitment` is disabled (404) unless the server sets `RECEIPT_ACCESS_TOKEN`; with a token it requires `Authorization: Bearer <token>` or `X-Receipt-Token` and returns 403 otherwise. Share receipts through the URL fragment or as a file, not through the server.
- **MOCK mode is local development only.** It is always labeled, and mock receipts never verify.
- **Rate limits and size limits are in-memory and per instance.** A single local server is assumed.

## Demo walkthrough

1. `npm start` and open http://127.0.0.1:8787.
2. The header badge shows `LIVE Â· NEAR TEE` when `.env` has a NEAR key, `MOCK Â· no API key` otherwise.
3. Click **Strong eligibility** (or **Partially eligible**, **Not eligible**), then **Evaluate in NEAR TEE**. A live call takes roughly 20â€“70 seconds while attestation and signature verification run.
4. Read the grade, reason, token usage, estimated cost and receipt summary on the same screen.
5. Click **Record commitment on BNB testnet**. The register tx, block and gas appear; a shareable verifier link appears.
6. Open the link in a new tab: the public verifier decodes the receipt from the URL fragment and shows `VERIFIED` with per-check results, `MATCH`, the register tx and explorer links.
7. Edit one character of the grade in the pasted receipt and press verify again: it becomes `MISMATCH`.

## Run locally

Requirements: Node.js 24.22.1 up to 26.x (`engines.node: ">=24.22.1 <27"` in `package.json`; `.node-version` pins `24.24.0`, the version used for the final `npm ci` and test run). On Windows PowerShell with script execution disabled, use `npm.cmd` or `cmd /c "npm ..."`.

```powershell
npm install
npm run test:contracts     # Hardhat: 8 tests
npm run test:backend       # node:test: 79 tests, live NEAR test runs when a key is present
npm start                  # http://127.0.0.1:8787
```

Environment (`.env` in the repo root is read at startup, gitignored, never logged, never overrides variables already set in the process):

| Variable | Purpose |
| --- | --- |
| `NEAR_AI_API_KEY` | NEAR AI Cloud key. Absent â†’ MOCK mode. `NEARAI_API_KEY` accepted as fallback. |
| `BSC_TESTNET_RPC_URL` | BSC testnet RPC. Default `https://bsc-testnet-rpc.publicnode.com`; public fallbacks are tried on failure. |
| `BNB_TESTNET_PRIVATE_KEY` | Testnet-only relayer key for `POST /api/commitments` and contract deployment. Without it the backend returns unsigned calldata. |
| `REGISTRY_ADDRESS` | Optional override; otherwise read from `contracts/deployments/bsc-testnet.json`. Leave unset or empty to use the deployed testnet registry; the sentinel `__none__` disables it in tests. Requests cannot override the registry. |
| `RECEIPT_ACCESS_TOKEN` | Optional server-only token for `GET /api/receipts/:commitment`. Unset means the endpoint is disabled (404). |
| `PORT` | Default 8787. When `PORT` is set by the hosting platform, the server binds `0.0.0.0` so the platform can detect the open port. |
| `HOST` | Optional bind address. Overrides the automatic choice. Unset and no `PORT` â†’ `127.0.0.1`; unset with `PORT` set â†’ `0.0.0.0`. |
| `EVAL_TIMEOUT_MS` | Live inference timeout, default 240000 ms. On timeout: HTTP 504, no mock fallback. |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window, default 60000 ms. |
| `RATE_LIMIT_EVAL_MAX` / `RATE_LIMIT_COMMIT_MAX` / `RATE_LIMIT_VERIFY_MAX` | Per-IP requests per window: 10 / 10 / 60. |

No mainnet key and no real funds are used anywhere. Keys stay in the backend process and never reach the browser.

### Backend hardening

- **Rate limit per IP**: in-memory fixed window on `POST /api/evaluate`, `POST /api/commitments`, `POST /api/verify`, separate buckets. Returns 429 with `code: RATE_LIMITED`, `Retry-After`, and `RateLimit-*` headers. `X-Forwarded-For` is ignored (no trust proxy), so the limit cannot be spoofed around.
- **Document size**: max 200,000 characters (HTTP 413), JSON body max 256 KB (HTTP 413, `BODY_TOO_LARGE`).
- **Timeout**: live evaluation is wrapped in a hard deadline. On expiry the API returns 504 `LIVE_TIMEOUT` with a clear message and `live: true`.
- **No silent mock fallback**: when a NEAR key is configured, every failure returns 502/504. Mock is only chosen when no key exists, and mock receipts are labeled MOCK and rejected by the verifier.
- **Secrets**: the API key is read only by the backend; error messages redact it; no endpoint returns it.

### API summary

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | mode (`live`/`mock`), model, chain config, relayer flag. |
| GET | `/api/samples` | Three synthetic sample documents. |
| POST | `/api/evaluate` | `{document}` â†’ grade, reason, receipt (with usage and cost), commitment, unsigned register tx. |
| POST | `/api/commitments` | `{commitment}` â†’ relayer registration on chain 97 with RPC fallback, or `PENDING_RELAYER` with unsigned tx, or `PENDING_DEPLOYMENT`. |
| POST | `/api/verify` | `{receipt, document?}` â†’ verdict (`VERIFIED`/`NOT_REGISTERED`/`MISMATCH`/`MOCK_NOT_ATTESTED`), per-check results including `signer_official`, onchain status against the official server registry, register tx link. Any `registryAddress` in the body is ignored. |
| GET | `/api/receipts/:commitment` | Private. 404 unless `RECEIPT_ACCESS_TOKEN` is set on the server; then requires the matching bearer token or `X-Receipt-Token`, else 403. |

## Hardening (Phase 5.4)

- **Real client IP**: behind Render (`TRUST_PROXY=1`) the limiter uses the last `X-Forwarded-For` entry, appended by the proxy. Client-supplied entries to its left are ignored, so forged headers cannot move a request to another bucket. Without `TRUST_PROXY`, the header is ignored and the socket address is used.
- **Credit-drain guard**: `POST /api/evaluate` allows at most 2 concurrent evaluations globally; further callers receive an honest `429 EVAL_BUSY` with `Retry-After`. A global daily quota (`EVAL_DAILY_QUOTA`, default 50) returns `429 EVAL_DAILY_QUOTA` with a friendly message and the reset time (midnight UTC). Both are configurable by env.
- **Security headers** on pages, assets and API: strict `Content-Security-Policy` (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `img-src 'self' data:`, `connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, minimal `Permissions-Policy`, and no `X-Powered-By`.
- **Clean errors**: malformed JSON returns `400 {"error":"Invalid JSON body.","code":"INVALID_JSON"}` with no parser internals. Unknown `/api/*` returns JSON 404; unknown web paths return a simple Notary Vault 404 page. Stack traces are never sent.
- **Visible redaction**: the hero extract is a dark hairline strip (ink-blue left rule, no white block) with thick flat black marker bars: slightly irregular rectangular ends, a very thin pale rim so they read on the dark ground, ink texture, one bar tilted 0.4 degrees. No hidden text is in the DOM.

## Frontend and brand assets

The interface follows a **Notary Vault** design language: a registry of sealed evidence, not a landing page.

- **Surface**: flat ink black (`#08090b`) with a very faint hairline archive grid. No background gradients, no gradient text, no neon glow, no coloured shadows.
- **Form**: sharp corners (radius at most 2px), 1px hairline rules separating sections, almost no cards. No pill badges: labels are small uppercase monospace with an underline.
- **Type**: large editorial serif headlines in flat ink white (`Georgia`, `Times New Roman`, serif system stack), uppercase monospace archive labels and numbers, clean system sans for body text. No external or hotlinked fonts.
- **Colour economy**: NEAR ink blue `#2f6bff` for seals, active rules and reads; BNB gold `#d9a514` only on onchain elements (commitment cell, recorded-on-BNB strip, register button, BscScan links, official BNB mark); green `#3fae72` and red `#d64545` only for verifier verdict stamps and progress failure. Everything else is ink black, paper white and ink grey.
- **Hero**: giant left-aligned serif headline "Prove the verdict. Never expose the evidence." with a narrow subtitle, a redacted extract with irregular black marker strokes (ink texture, one bar tilted 0.4 degrees) that sweep in once, a large circular seal watermark rotated behind the hero (ink blue, low opacity), and archive metadata as a document letterhead on the right: CASE, TRACK, CHAIN, MODEL, STATUS.
- **Pipeline**: five exhibits, `EXHIBIT 01` to `EXHIBIT 05`, laid out as a hairline ledger (five columns on desktop, stacked hairline rows on mobile), not five cards. Steps 01, 03 and 05 are single-colour ink engraving line art drawn inline (sealed document, sealed grade certificate, magnifier over a receipt with three check rows). Step 02 uses the official NEAR tile-color mark and step 04 the official BNB Chain gold mark, unmodified.
- **Motion**: minimal and meaningful only: the step 03 seal presses in once when a real grade arrives, the redaction bars sweep in once, verifier checks are entered in order, and the verdict stamp hits once. No looping, floating or pulsing animation. `prefers-reduced-motion: reduce` disables every animation.
- **Form and result**: the demo is a submission sheet (`Form SV-01`) with monospace labels, square fields, a custom monospace CHOOSE FILE control (native input hidden but keyboard and screen-reader accessible, selected file name shown beside it) and ink-blue square buttons. The grade is printed like a verdict (huge serif letter, reason as an official note, small monospace usage and cost). The receipt is a paper certificate with a double rule, a circular seal and a gold-foil strip once recorded on BNB; the raw JSON stays available under "Technical view".
- **Verifier**: numbered minutes of examination with ink check marks entered in order, ending in a large rotated double-border notary stamp: `VERIFIED` in green, `MISMATCH` in red, `NOT_REGISTERED` in ink grey. Contract and register transaction links carry the official BNB mark.
- **Honesty**: trust limits are shown as official footnotes, the live status is an archive label (`LIVE Â· NEAR TEE` with the official NEAR mark), and samples are labelled synthetic.
- **Brand marks**: `frontend/assets/near-tile-color.svg` comes from the NEAR AI brand page (`https://near.ai/brand`, asset `tile-color.svg`, blue tile with white mark). `frontend/assets/bnb-chain-mark-gold.svg` comes from the BNB Chain brand guidelines (`https://www.bnbchain.org/en/brand-guidelines`, asset `BNB Chain_Symbol_Yellow.svg`, `#F0B90B`). Both files are stored locally and served from `/assets/`, unmodified in shape and colour, scaled proportionally, with no hotlinks. SealedVerdict's own mark is not designed in this phase. All logos remain trademarks of their owners.

## Deploy (Render)

The backend is a single Node web service that also serves the frontend; no separate build step or static site is needed.

| Setting | Value |
| --- | --- |
| Runtime | Node (uses `.node-version` â†’ `24.24.0`, also allowed by `engines.node: ">=24.22.1 <27"`) |
| Build command | `npm ci` |
| Start command | `npm start` |
| Health check path | `/api/health` |

Environment variables to set in the Render dashboard (never in the repo, never committed):

- `NEAR_AI_API_KEY` â€” NEAR AI Cloud key. Without it the service runs in MOCK mode.
- `BNB_TESTNET_PRIVATE_KEY` â€” testnet-only relayer key for recording commitments on BSC testnet (chainId 97). Fund it with a little testnet tBNB.
- Optional: `BSC_TESTNET_RPC_URL`, `REGISTRY_ADDRESS`, `RECEIPT_ACCESS_TOKEN`, `EVAL_TIMEOUT_MS`, `RATE_LIMIT_*`, `EVAL_MAX_CONCURRENT` (default 2), `EVAL_DAILY_QUOTA` (default 50).
- Set `TRUST_PROXY=1` on Render. Render appends the real visitor IP at the end of `X-Forwarded-For`; the rate limiter buckets by that last entry only, so two visitors no longer share one proxy bucket and client-forged earlier entries cannot switch buckets. Leave `TRUST_PROXY` unset when the server is reachable directly, because then the header is ignored entirely.
- **`TRUST_PROXY` on Render is automatic**: Render sets `RENDER=true` on every service, and `trustProxy()` treats that as trusted-proxy mode, so the real visitor IP is used even when the dashboard cannot be edited. `TRUST_PROXY=1` still works; outside Render, with neither set, `X-Forwarded-For` is ignored and the socket IP is used. Without trusted-proxy mode every visitor shares one rate-limit bucket and a juror can be blocked by someone else's traffic.

Host and port: Render injects `PORT`. When `PORT` is present the server binds `0.0.0.0:$PORT`, so Render's port scan succeeds and the startup log shows the real host and port it bound (for example `host 0.0.0.0 port 10000`). Locally without `PORT` it binds `127.0.0.1:8787`. An explicit `HOST` always wins.

Honest limits of hosting on Render:

- **Free instances have an ephemeral disk.** `backend/data/` (stored receipts and the local registration index) is lost on every restart, redeploy or spin-down.
- **Shareable verifier links keep working after a restart.** The receipt travels in the URL fragment (`#/verify?r=sv1.â€¦`), is decoded in the browser, and verification is stateless: offline signature and pinned-signer checks plus an onchain `eth_call` to the registry. Nothing in `backend/data/` is needed for `POST /api/verify`.
- **Record the commitment before the instance restarts.** `POST /api/commitments` looks up the stored receipt to read its grade and model id; if `backend/data/` was wiped, that lookup returns 404 and the receipt must be evaluated again. Onchain records already written stay on BNB testnet permanently.
- Free instances spin down after idle time, so the first request after a pause is slow. In-memory rate-limit counters reset on restart.
- The relayer key lives only in the hosting dashboard environment and is used only server-side; it never reaches the browser. Use a dedicated testnet-only wallet with minimal tBNB.

## Repository layout

```
BNB Privacy Hackathon track Near/
  package.json / package-lock.json        npm workspaces root (backend, contracts), engines.node
  .node-version                           pins Node 24.24.0
  .env.example                            env names, no real values
  frontend/
    index.html                            single-page demo + public verifier
    styles.css
    app.js                                routing, mode badge, samples, evaluate
    result.js                             grade, usage, cost, receipt, register, share link
    verify.js                             public verifier: link decode, auto-verify, checks
    share.js                              base64url receipt fragment encode/decode (browser)
    assets/near-tile-color.svg            official NEAR AI tile-color mark, unmodified (near.ai/brand)
    assets/bnb-chain-mark-gold.svg        official BNB Chain symbol, yellow/gold mark, unmodified (bnbchain.org brand guidelines)
  backend/
    src/config.mjs                        env, constants, prices, .env loader
    src/prompt.mjs                        eligibility prompt, strict JSON parser, number redaction
    src/commitment.mjs                    hashing, sv1/sv2 commitment encoding, signed-text parser
    src/receipt.mjs                       receipt builder, SDK result normalization, mock receipt
    src/receipt-verify.mjs                offline checks
    src/evaluator.mjs                     live TEE call, timeout, mock, usage capture
    src/ratelimit.mjs                     per-IP rate limiter
    src/samples.mjs                       synthetic sample documents
    src/share.mjs                         receipt link encode/decode + compact link receipt
    src/store.mjs                         JSON file store (receipts, registrations)
    src/chain.mjs                         BSC testnet 97 registry read + relayer write with RPC fallback
    src/app.mjs                           Express routes and hardening
    src/server.mjs                        local server on 127.0.0.1:8787
    scripts/live-smoke.mjs                live NEAR smoke test (prints PENDING without key)
  contracts/
    contracts/CommitmentRegistry.sol
    test/CommitmentRegistry.ts
    hardhat.config.ts
    scripts/deploy-testnet.mjs            chain 97 only
    scripts/local-proof.mjs               local EDR proof, not testnet
    deployments/bsc-testnet.json          deployed address + deploy tx record
  tests/
    commitment.test.mjs   prompt.test.mjs   receipt.test.mjs   api.test.mjs
    hardening.test.mjs    share.test.mjs    config.test.mjs   live.pending.test.mjs
    helpers.mjs
```

## Tests

- `npm run test:contracts`: 8 passing. Covers register, event, grades Aâ€“D, creator = msg.sender, zero hash, invalid grades, empty model, duplicates, unknown lookups.
- `npm run test:backend`: 87 tests covering real-IP rate limiting behind a trusted proxy, evaluate concurrency and daily quota guards, security headers, generic JSON parse errors and 404 responses, plus host/port binding (local `127.0.0.1:8787`, hosting `PORT` â†’ `0.0.0.0`, explicit `HOST` wins), Node engine pin, static frontend including the local official NEAR and BNB Chain logo assets, commitment encoding (`sv1`/`sv2`), signed-text parsing, prompt parsing and number redaction, offline receipt verification (pinned signer, Ed25519, ECDSA, gateway, mock, tampering), API flows, rate limits, body and document size limits, live timeout (504, no mock), live failure (502, no key leak), receipt-link encode/decode, corrupted receipts rejected, sample endpoint, and one live NEAR test that runs when `NEAR_AI_API_KEY` is present and is reported as skipped otherwise.

## Roadmap (not built in this phase)

- Mode B: secret negotiation boundary.
- C: checkout flow.

## Honest status

- Live NEAR TEE inference: working, `provider_tee` receipts verified offline.
- BNB testnet contract: deployed at `0xbBC4136Cab2E17f985332b9572056F7F635b11B7`; three commitments recorded; lookup and verifier page show `MATCH`/`VERIFIED`.
- Free public testnet RPCs occasionally answer `txpool is full` or fail fee discovery. The backend pins a 1 gwei legacy gas price, retries across public RPCs, and checks `isRegistered` before sending so a landed transaction is never sent twice.
