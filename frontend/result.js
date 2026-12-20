// SealedVerdict frontend: result and onchain registration on the single demo screen.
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

  $("res-grade").textContent = r.grade;
  $("res-reason").textContent = r.reason;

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

  const ch = SV.last.chain || {};
  const fallbackRegistry = SV.health?.chain?.registryAddress || "";
  const reg = SV.last.registration || null;
  fillDl($("res-chain-fields"), [
    ["Network", "BNB testnet (chainId 97)"],
    ["Registry address", ch.registryAddress || fallbackRegistry || "not configured"],
    ["Commitment", r.commitment],
    ["Status", reg?.status || ch.status || "not registered yet"],
    ["Register tx", reg?.txHash || ""],
    ["Block", reg?.blockNumber ?? ""],
    ["Gas used", reg?.gasUsed || ""],
    ["Explorer", reg?.explorer || ""],
  ]);

  const shareBox = $("share-box");
  if (reg?.status === "REGISTERED" && reg.txHash) {
    const url = buildShareUrl(location.origin, r);
    $("share-url").value = url;
    const explorer = $("share-explorer");
    explorer.href = reg.explorer || `https://testnet.bscscan.com/tx/${reg.txHash}`;
    explorer.textContent = `Register tx ${String(reg.txHash).slice(0, 12)}… on BscScan`;
    shareBox.hidden = false;
    setStatus($("register-status"), "Recorded on BNB testnet. Share the verifier link below.", "ok");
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
