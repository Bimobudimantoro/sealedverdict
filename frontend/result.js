// SealedVerdict frontend: result certificate, grade moment and onchain registration.
const GRADE_NOTES = {
  A: "Strong fit for the stated criteria",
  B: "Good fit, minor gaps",
  C: "Partial fit, clear gaps",
  D: "Weak fit, major gaps",
};

function renderResult() {
  if (!SV.last) {
    try {
      const raw = sessionStorage.getItem("sv-last-receipt");
      if (raw) {
        const r = JSON.parse(raw);
        SV.last = { receipt: r, commitment: r.commitment, mode: r.mode, chain: null };
      }
    } catch {
      SV.last = null;
    }
  }
  const body = $("result-body");
  if (!SV.last) {
    body.hidden = true;
    return;
  }
  body.hidden = false;
  const r = SV.last.receipt;
  const grade = String(r.grade || "").toUpperCase();

  // Grade moment
  const card = $("grade-card");
  card.dataset.grade = grade;
  // Hero step 03 mirrors the grade letter and its color (A green, B blue, C yellow, D red).
  const heroGlyph = $("hero-grade-glyph");
  if (heroGlyph) {
    heroGlyph.textContent = grade || "A";
    const heroNode = heroGlyph.closest(".grade-node");
    if (heroNode) heroNode.dataset.grade = grade || "A";
  }
  $("res-grade").textContent = r.grade;
  $("res-grade").dataset.grade = grade;
  $("res-grade-label").textContent = GRADE_NOTES[grade] || "";
  $("res-reason").textContent = r.reason;
  const usageText = r.usage
    ? `${r.usage.prompt_tokens} prompt + ${r.usage.completion_tokens} completion = ${r.usage.total_tokens} tokens` +
      (r.usage.completion_tokens_details?.reasoning_tokens !== undefined
        ? ` (reasoning ${r.usage.completion_tokens_details.reasoning_tokens})`
        : "") +
      (r.costEstimateUsd !== undefined && r.costEstimateUsd !== null ? ` · est. $${r.costEstimateUsd}` : "")
    : r.mode === "live"
      ? "Token usage not reported by the gateway."
      : "MOCK receipt: no token usage, no cost.";
  $("res-usage-line").textContent = usageText;

  // Attestation
  const att = $("res-attestation");
  const det = $("res-attestation-detail");
  if (r.mode === "live") {
    att.textContent = `LIVE · ${r.signatureKind}`;
    att.className = "attestation live";
    det.textContent =
      r.signatureKind === "provider_tee"
        ? "NEAR AI Private Inference in a TEE. Attestation verified before the prompt. Response signed by the model TEE signer (provider_tee, strongest kind) and verified with verifyResponse()."
        : "Attestation verified before the prompt. Response signed by the NEAR gateway (gateway signature) and verified with verifyResponse().";
  } else {
    att.textContent = "MOCK · not attested";
    att.className = "attestation mock";
    det.textContent = "MOCK MODE: NEAR_AI_API_KEY is not configured. No TEE inference ran and no signature exists. This receipt cannot pass verification.";
  }
  // Onchain registration facts (local state, or carried inside a restored receipt)
  const ch = SV.last.chain || {};
  const fallbackRegistry = SV.health?.chain?.registryAddress || "";
  const carried = r.registration && typeof r.registration === "object" ? r.registration : null;
  const reg = SV.last.registration || carried || null;
  const txHash = reg?.txHash || "";
  const txExplorer = reg?.explorer || (txHash ? `https://testnet.bscscan.com/tx/${txHash}` : "");
  const registryAddr = ch.registryAddress || fallbackRegistry || "";
  const registered = Boolean(txHash && (reg?.status === "REGISTERED" || carried));

  // Certificate
  $("cert-grade").textContent = r.grade;
  $("cert-grade").dataset.grade = grade;
  $("cert-grade-note").textContent = r.mode === "live" ? "Attested TEE verdict" : "MOCK · not attested";
  $("cert-model").textContent = r.model || "–";
  $("cert-mode").textContent = r.mode === "live" ? "NEAR AI Private Inference · live" : "MOCK mode · no TEE inference";
  $("cert-signer-algo").textContent =
    r.mode === "live" ? `${r.signatureKind || "?"} · ${r.signingAlgo || "?"}` : "none (MOCK receipt)";
  $("cert-signer").textContent = r.signingAddress || "–";
  $("cert-created").textContent = r.createdAt || "–";
  $("cert-completion").textContent = r.completionId ? `completion ${r.completionId}` : "";
  $("cert-commitment").textContent = r.commitment || "–";
  const certTx = $("cert-tx");
  certTx.innerHTML = "";
  if (registered) {
    certTx.append("Register tx: ");
    const a = document.createElement("a");
    a.href = txExplorer;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.className = "link gold";
    a.textContent = txHash;
    certTx.append(a);
  } else {
    certTx.textContent =
      ch.status === "PENDING_DEPLOYMENT"
        ? "Registry not deployed in this environment. Offline verification still works."
        : "Not recorded on BNB yet. Use the onchain card below to record this commitment.";
  }
  const sealEl = $("cert-seal");
  if (sealEl) sealEl.classList.toggle("onchain", registered);

  // BNB moment
  const moment = $("bnb-moment");
  if (registered) {
    moment.hidden = false;
    $("bnb-moment-text").textContent =
      "Recorded on BNB testnet" +
      (reg.blockNumber ? ` · block ${reg.blockNumber}` : "") +
      (reg.gasUsed ? ` · gas ${reg.gasUsed}` : "") +
      ".";
    $("bnb-moment-link").href = txExplorer;
    $("bnb-moment-link").textContent = "View transaction on BscScan";
  } else {
    moment.hidden = true;
  }

  // Technical view: all fields + raw JSON
  const usage = r.usage
    ? `${r.usage.prompt_tokens} prompt / ${r.usage.completion_tokens} completion / ${r.usage.total_tokens} total tokens` +
      (r.usage.completion_tokens_details?.reasoning_tokens !== undefined
        ? ` (reasoning ${r.usage.completion_tokens_details.reasoning_tokens})`
        : "")
    : r.mode === "live"
      ? "not reported"
      : "MOCK (no token usage)";
  fillDl($("res-fields"), [
    ["Mode", r.mode === "live" ? "live (NEAR TEE verified)" : "MOCK (no API key)"],
    ["Model", r.model],
    ["Grade", r.grade],
    ["Reason", r.reason],
    ["Usage", usage],
    ["Estimated cost", r.usage ? `$${r.costEstimateUsd}` : ""],
    ["Completion id", r.completionId],
    ["Signature kind", r.signatureKind],
    ["Signing algo", r.signingAlgo],
    ["Signing address", r.signingAddress],
    ["Signed text", r.signedText],
    ["Signature", r.signature],
    ["Document hash (sha256)", r.documentHash],
    ["Commitment", r.commitment],
    ["Created at", r.createdAt],
  ]);
  $("raw-json").textContent = JSON.stringify(r, null, 2);

  fillDl($("res-chain-fields"), [
    ["Network", "BNB testnet (chainId 97)"],
    ["Registry address", registryAddr || "not configured"],
    ["Commitment", r.commitment],
    ["Status", reg?.status || ch.status || (registered ? "REGISTERED" : "not registered yet")],
    ["Register tx", txHash],
    ["Block", reg?.blockNumber ?? ""],
    ["Gas used", reg?.gasUsed || ""],
    ["Explorer", txExplorer],
  ]);
  // Share box (copy verifier link) + register status
  const shareBox = $("share-box");
  if (registered) {
    const url = buildShareUrl(location.origin, r);
    $("share-url").value = url;
    const explorer = $("share-explorer");
    explorer.href = txExplorer;
    explorer.textContent = `Register tx ${String(txHash).slice(0, 12)}… on BscScan`;
    shareBox.hidden = false;
    setStatus($("register-status"), "Recorded on BNB testnet. Copied link works for anyone; the receipt travels in the URL fragment.", "ok");
  } else {
    shareBox.hidden = true;
    if (ch.status === "PENDING_DEPLOYMENT") {
      setStatus($("register-status"), "Registry not deployed in this environment. Offline verification still works.", "err");
    }
  }
}

$("btn-download").addEventListener("click", () => {
  if (!SV.last) return;
  const blob = new Blob([JSON.stringify(SV.last.receipt, null, 2) + "\n"], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `sealedverdict-receipt-${SV.last.receipt.grade}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$("btn-go-verify").addEventListener("click", () => {
  if (SV.last) {
    $("verify-receipt").value = JSON.stringify(SV.last.receipt, null, 2);
  }
  location.hash = "#/verify";
});

$("btn-copy-share").addEventListener("click", async () => {
  const status = $("register-status");
  const url = $("share-url").value;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    setStatus(status, "Verifier link copied.", "ok");
  } catch {
    $("share-url").select();
    setStatus(status, "Select the link and copy it manually.", "err");
  }
});

$("btn-register").addEventListener("click", async () => {
  if (!SV.last) return;
  const status = $("register-status");
  const btn = $("btn-register");
  btn.disabled = true;
  setStatus(status, "Submitting commitment registration to BNB testnet…");
  try {
    const out = await api("/api/commitments", { commitment: SV.last.commitment });
    if (out.status === "REGISTERED") {
      const registration = {
        status: out.status,
        txHash: out.txHash,
        blockNumber: out.blockNumber,
        gasUsed: out.gasUsed,
        explorer: out.explorer,
      };
      SV.last.registration = registration;
      // Carry the register tx inside the shared receipt so the public verifier can link it.
      SV.last.receipt.registration = { txHash: out.txHash, blockNumber: out.blockNumber, explorer: out.explorer };
      try {
        sessionStorage.setItem("sv-last-receipt", JSON.stringify(SV.last.receipt));
      } catch {
        // optional storage
      }
      SV.last.chain = { ...(SV.last.chain || {}), status: out.status, txHash: out.txHash };
    } else if (out.status === "PENDING_RELAYER") {
      setStatus(status, "PENDING: no relayer key on the backend. Offline verification still works.", "err");
    } else {
      setStatus(status, "PENDING: " + (out.detail || out.status), "err");
    }
    renderResult();
  } catch (err) {
    const prefix = err.status === 429 ? "Rate limited: " : "Error: ";
    setStatus(status, prefix + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

