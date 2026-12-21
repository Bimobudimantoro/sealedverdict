// SealedVerdict frontend: shared helpers, routing, mode badge, samples, evaluate flow.
const SV = {
  health: null,
  last: null,
  samples: [],
  lastDocument: null, // kept in memory only, never persisted or put in a URL
};

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function fillDl(node, pairs) {
  node.innerHTML = pairs
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => {
      if (v && typeof v === "object" && typeof v.href === "string" && /^https:\/\//i.test(v.href)) {
        return `<dt>${esc(k)}</dt><dd><a href="${esc(v.href)}" target="_blank" rel="noreferrer">${esc(v.label || v.href)}</a></dd>`;
      }
      return `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
    })
    .join("");
}

function setStatus(el, text, kind = "") {
  el.textContent = text;
  el.className = "status" + (kind ? " " + kind : "");
}

async function api(path, body) {
  let res;
  try {
    res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Cannot reach the backend. Is it running?");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = { error: "Non-JSON response from backend" };
  }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.code || "";
    throw err;
  }
  return data;
}

// Honest progress panel: the backend performs these stages inside one request
// and returns nothing until the TEE response arrives. While waiting, every
// stage is labeled "waiting"; stages become "done" only on a real response.
const STAGES = ["encrypt", "attest", "grade", "sign"];
function setProgressStates(states) {
  const box = $("eval-progress");
  if (!box) return;
  box.hidden = false;
  box.querySelectorAll(".progress-steps li").forEach((li) => {
    const st = states[li.dataset.stage] || "waiting";
    li.className = st;
    li.querySelector(".p-state").textContent = st;
  });
  const head = box.querySelector(".progress-title");
  if (head) head.textContent = states.encrypt === "done" ? "Response received from the NEAR TEE." : "Waiting for the NEAR TEE response…";
  const sp = box.querySelector(".spinner");
  if (sp) sp.hidden = states.encrypt === "done" || states.encrypt === "failed";
  if (states.encrypt === "failed") {
    const h = box.querySelector(".progress-title");
    if (h) h.textContent = "No TEE response. No stage completed.";
  }
}
function resetProgress(show) {
  const box = $("eval-progress");
  if (!box) return;
  box.hidden = !show;
  setProgressStates({});
}
function revealSeal() {
  const card = $("grade-card");
  if (!card) return;
  card.classList.remove("revealed");
  // Force a reflow so the reveal animation replays for each new result.
  void card.offsetWidth;
  card.classList.add("revealed");
  // Hero step 03 seal pulses once when a grade comes out.
  const node = document.querySelector(".grade-node");
  if (node) {
    node.classList.remove("pulse");
    void node.getBoundingClientRect();
    node.classList.add("pulse");
  }
}

function parseHash() {
  const raw = (location.hash || "#/submit").replace(/^#\/?/, "");
  const qIndex = raw.indexOf("?");
  const path = (qIndex === -1 ? raw : raw.slice(0, qIndex)) || "submit";
  const query = qIndex === -1 ? "" : raw.slice(qIndex + 1);
  return { path, query };
}

function showScreen(name) {
  const target = name === "verify" ? "verify" : "submit";
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  const el = $("screen-" + target);
  if (el) el.classList.add("active");
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === target));
  if (target === "submit" && typeof renderResult === "function") renderResult();
}

function route() {
  const { path, query } = parseHash();
  showScreen(path);
  if (path === "verify") {
    const r = new URLSearchParams(query).get("r");
    if (r) $("verify-link").value = location.href;
    if (typeof handleVerifyLinkParam === "function") handleVerifyLinkParam(r, { auto: Boolean(r) });
  }
}

async function loadHealth() {
  const badge = $("mode-badge");
  try {
    const h = await api("/api/health");
    SV.health = h;
    const ds = $("dossier-status");
    if (h.mode === "live") {
      // Official NEAR AI tile-color mark (near.ai/brand) beside the live archive label.
      badge.innerHTML =
        '<img class="badge-logo" src="/assets/near-tile-color.svg" alt="NEAR AI" width="16" height="16" />LIVE · NEAR TEE';
      badge.className = "badge badge-live";
      if (ds) ds.textContent = "LIVE · TEE attested";
    } else {
      badge.textContent = "MOCK · no API key";
      badge.className = "badge badge-mock";
      if (ds) ds.textContent = "MOCK · not attested";
    }
  } catch {
    badge.textContent = "backend offline";
    badge.className = "badge badge-wait";
    const ds = $("dossier-status");
    if (ds) ds.textContent = "backend offline";
  }
}

async function loadSamples() {
  try {
    const data = await api("/api/samples");
    SV.samples = data.samples || [];
    $("sample-row").innerHTML = SV.samples
      .map(
        (s, i) =>
          `<button type="button" class="secondary sample-btn" data-sample="${esc(s.id)}" title="${esc(s.hint)}">${esc(s.label)}</button>`,
      )
      .join("");
    document.querySelectorAll("[data-sample]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sample = SV.samples.find((s) => s.id === btn.dataset.sample);
        if (!sample) return;
        $("doc-text").value = sample.text;
        $("doc-file").value = "";
        document.querySelectorAll("[data-sample]").forEach((b) => b.classList.toggle("selected", b === btn));
        setStatus($("submit-status"), `Loaded synthetic sample: ${sample.label}. Press Evaluate.`);
      });
    });
  } catch {
    $("sample-row").innerHTML = `<span class="small">Samples unavailable (backend offline).</span>`;
  }
}

$("doc-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if ($("doc-file-name")) $("doc-file-name").textContent = file.name;
  const text = await file.text();
  $("doc-text").value = text;
  setStatus($("submit-status"), `Loaded ${file.name} (${text.length} chars, not sent yet)`);
});

$("btn-clear").addEventListener("click", () => {
  $("doc-text").value = "";
  $("doc-file").value = "";
  if ($("doc-file-name")) $("doc-file-name").textContent = "No file selected";
  SV.last = null;
  SV.lastDocument = null;
  try {
    sessionStorage.removeItem("sv-last-receipt");
  } catch {
    // optional storage
  }
  document.querySelectorAll("[data-sample]").forEach((b) => b.classList.remove("selected"));
  resetProgress(false);
  if (typeof renderResult === "function") renderResult();
  setStatus($("submit-status"), "Cleared");
});

$("btn-evaluate").addEventListener("click", async () => {
  const documentText = $("doc-text").value;
  const status = $("submit-status");
  if (!documentText.trim()) return setStatus(status, "Pick a sample or paste a document first.", "err");
  if (documentText.length > 200000) return setStatus(status, "Document too large: max 200,000 characters.", "err");
  const btn = $("btn-evaluate");
  btn.disabled = true;
  resetProgress(true);
  setStatus(status, "Evaluating in NEAR TEE… attestation is verified before the prompt and the response signature after it.");
  try {
    const out = await api("/api/evaluate", { document: documentText });
    SV.last = out;
    SV.lastDocument = documentText;
    try {
      sessionStorage.setItem("sv-last-receipt", JSON.stringify(out.receipt));
    } catch {
      // session storage is optional
    }
    setProgressStates({ encrypt: "done", attest: "done", grade: "done", sign: "done" });
    setStatus(status, out.mode === "live" ? "Done: live TEE verdict." : "Done: MOCK verdict (no NEAR_AI_API_KEY configured).", "ok");
    if (typeof renderResult === "function") renderResult();
    if (out.mode === "live") revealSeal();
    $("result-body").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    setProgressStates({ encrypt: "failed", attest: "waiting", grade: "waiting", sign: "waiting" });
    const prefix = err.status === 429 ? "Rate limited: " : err.status === 504 ? "Timed out: " : "Error: ";
    setStatus(status, prefix + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

window.addEventListener("hashchange", route);
window.addEventListener("DOMContentLoaded", async () => {
  await loadHealth();
  await loadSamples();
  route();
});
