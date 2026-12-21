// SealedVerdict frontend: public verifier screen. Never renders the supplied document.
const VERDICT_TEXT = {
  VERIFIED: "Receipt signature valid, signer is the pinned official NEAR signer, and commitment matches the onchain record at the official registry.",
  MISMATCH: "Receipt, signer, or onchain record does not match. See failed checks below.",
  NOT_REGISTERED: "Receipt is valid, but this commitment is not recorded onchain at the official registry yet. Ask the holder to record it, then verify again.",
  MOCK_NOT_ATTESTED: "Mock receipt: no TEE inference and no signature. Not attested.",
};

let verifySeq = 0;

function handleVerifyLinkParam(param, { auto = false } = {}) {
  if (!param) return;
  const linkStatus = $("verify-link-status");
  try {
    const receipt = decodeReceiptFragment(param);
    $("verify-receipt").value = JSON.stringify(receipt, null, 2);
    setStatus(linkStatus, "Receipt decoded from link in this browser. It was not sent to any server.", "ok");
    if (auto) runVerify();
  } catch (err) {
    setStatus(linkStatus, "Invalid receipt link: " + err.message, "err");
    $("verify-output").hidden = true;
  }
}

$("btn-load-link").addEventListener("click", () => {
  const value = $("verify-link").value.trim();
  if (!value) return setStatus($("verify-link-status"), "Paste a receipt link first.", "err");
  const q = value.indexOf("?r=");
  const param = q !== -1 ? value.slice(q + 3) : value.includes("#") ? value.slice(value.indexOf("#") + 1) : value;
  handleVerifyLinkParam(param, { auto: false });
});

$("verify-receipt-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if ($("verify-file-name")) $("verify-file-name").textContent = file.name;
  $("verify-receipt").value = await file.text();
  setStatus($("verify-status"), `Loaded ${file.name}`);
});

$("btn-verify-clear").addEventListener("click", () => {
  $("verify-receipt").value = "";
  $("verify-doc").value = "";
  $("verify-receipt-file").value = "";
  if ($("verify-file-name")) $("verify-file-name").textContent = "No file selected";
  $("verify-link").value = "";
  $("verify-output").hidden = true;
  setStatus($("verify-status"), "Cleared");
  setStatus($("verify-link-status"), "");
  if (location.hash.includes("?r=")) history.replaceState(null, "", "#/verify");
});

$("btn-verify").addEventListener("click", () => runVerify());

async function runVerify() {
  const status = $("verify-status");
  let receipt;
  try {
    receipt = JSON.parse($("verify-receipt").value);
  } catch {
    return setStatus(status, "Receipt is not valid JSON.", "err");
  }
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    return setStatus(status, "Receipt must be a JSON object.", "err");
  }
  const doc = $("verify-doc").value;
  const btn = $("btn-verify");
  const seq = ++verifySeq;
  btn.disabled = true;
  // Hero step 05: check marks light up in sequence while the verifier runs.
  const verifyNode = document.querySelector(".verify-node");
  if (verifyNode) {
    verifyNode.classList.remove("checking");
    void verifyNode.getBoundingClientRect();
    verifyNode.classList.add("checking");
  }
  setStatus(status, "Verifying signature, pinned signer, and onchain commitment…");
  try {
    // The registry address is chosen by the server, never by this page.
    const body = { receipt };
    if (doc.length > 0) body.document = doc;
    const out = await api("/api/verify", body);
    if (seq !== verifySeq) return;
    renderVerify(out);
    // The document was only needed for the hash check; drop it from the textarea.
    $("verify-doc").value = "";
    setStatus(status, "Done.");
  } catch (err) {
    if (seq !== verifySeq) return;
    const prefix = err.status === 429 ? "Rate limited: " : "Error: ";
    setStatus(status, prefix + err.message, "err");
  } finally {
    if (seq === verifySeq) btn.disabled = false;
  }
}

function safeHttpUrl(u) {
  return typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : "";
}

function renderVerify(out) {
  const box = $("verify-output");
  box.hidden = false;
  const stage = $("verify-stage");
  if (stage) stage.dataset.verdict = out.verdict || "";
  const banner = $("verify-verdict");
  banner.textContent = out.verdict;
  banner.className =
    "verdict-banner " +
    (out.verdict === "VERIFIED" ? "good" : out.verdict === "MISMATCH" ? "bad" : "warn");
  banner.title = VERDICT_TEXT[out.verdict] || "";
  $("verify-summary").textContent =
    `${VERDICT_TEXT[out.verdict] || out.verdict} · mode=${out.mode} · signatureKind=${out.signatureKind}` +
    (out.modelInSignedText ? ` · signed model=${out.modelInSignedText}` : "");
/*V2*/

  // Checks light up one by one (CSS stagger), then the verdict pops in.
  const checks = Array.isArray(out.checks) ? out.checks : [];
  const ul = $("verify-checks");
  ul.classList.remove("animate");
  ul.innerHTML = checks
    .map(
      (c, i) =>
        `<li style="--i:${i}"><span class="${c.ok ? "ok" : "fail"}">${c.ok ? "PASS" : "FAIL"}</span><span><span class="check-id">${esc(c.id)}</span><span class="check-detail">${esc(c.detail)}</span></span></li>`,
    )
    .join("");
  void ul.offsetWidth;
  ul.classList.add("animate");
  if (stage) {
    stage.classList.remove("pop");
    void stage.offsetWidth;
    banner.style.animationDelay = `${120 + checks.length * 110}ms`;
    stage.classList.add("pop");
  }

  const oc = out.onchain || {};
  const contractUrl = safeHttpUrl(oc.explorer);
  const txUrl = safeHttpUrl(oc.registerTxExplorer);
  const links = $("verify-explorer-row");
  if (links) {
    links.innerHTML = "";
    if (contractUrl) {
      const a = document.createElement("a");
      a.className = "btn ghost gold-link";
      a.href = contractUrl;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.innerHTML = '<img class="btn-logo" src="/assets/bnb-chain-mark-gold.svg" alt="" width="18" height="18" />';
      a.append("CommitmentRegistry on BscScan");
      links.append(a);
    }
    if (txUrl) {
      const a = document.createElement("a");
      a.className = "btn ghost gold-link";
      a.href = txUrl;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.innerHTML = '<img class="btn-logo" src="/assets/bnb-chain-mark-gold.svg" alt="" width="18" height="18" />';
      a.append("View register transaction on BscScan");
      links.append(a);
    }
  }

  const pairs = [["Status", oc.status], ["Detail", oc.detail || oc.rpcDetail]];
  if (oc.registryAddress) {
    pairs.push(["Registry", oc.registryAddress]);
    if (contractUrl) pairs.push(["Contract explorer", { href: contractUrl, label: "Open contract on BscScan" }]);
  }
/*V3*/

  if (oc.chainId) pairs.push(["Chain id", String(oc.chainId)]);
  if (oc.commitmentHash) pairs.push(["Onchain commitment", oc.commitmentHash]);
  if (oc.grade) pairs.push(["Onchain grade", oc.grade]);
  if (oc.modelId) pairs.push(["Onchain model id", oc.modelId]);
  if (oc.creator) pairs.push(["Creator (sender)", oc.creator]);
  if (oc.timestampIso) pairs.push(["Onchain timestamp", oc.timestampIso]);
  if (oc.status === "MATCH" || oc.status === "MISMATCH") {
    pairs.push(["Grade matches receipt", String(oc.gradeMatches)]);
    pairs.push(["Model matches receipt", String(oc.modelMatches)]);
  }
  if (oc.registerTx) pairs.push(["Register tx", oc.registerTx]);
  if (txUrl) pairs.push(["Register tx explorer", { href: txUrl, label: "Open transaction on BscScan" }]);
  if (out.attachment) {
    pairs.push(["Document supplied", out.attachment.documentSupplied ? "yes (hashed, never displayed or stored)" : "no"]);
    if (out.attachment.documentSupplied) pairs.push(["Document hash matches receipt", String(out.attachment.documentHashMatches)]);
  }
  fillDl($("verify-onchain"), pairs);

  $("verify-notes").innerHTML = (out.notes || []).map((n) => `<li>${esc(n)}</li>`).join("");
}
