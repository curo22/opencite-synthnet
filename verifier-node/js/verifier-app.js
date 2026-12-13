// OpenCite Verifier Node main page controller.
// Exports App with a single App.page instance shared by page forms and site-actions.js.
import {
  CITATION_CORPUS,
  VERIFICATION_DOMAINS,
  exportIssuerPublicIdentity,
  lookupCitationInCorpus,
  verifyClaimAgainstCorpus
} from "./citation-corpus.js";

const INITIAL_LEDGER = [
  {
    ledgerId: "OC-LOG-001",
    receiptId: "OC-RCPT-A19F4C02",
    claim: "Under the Worldwide Agentic Web MVP spec, BYOK API keys stay in the caller's browser and are never forwarded to peer agent sites.",
    verdict: "verified",
    confidenceScore: 94,
    verificationSource: "local-fallback",
    reviewerNote: "Genesis verification entry anchored to Worldwide Agentic Web MVP Profile 0.3 Section 4.",
    recordedAt: "2026-12-13T10:00:00.000Z",
    topSource: "CIT-001"
  }
];

export class VerifierPage {
  constructor() {
    this.version = 1;
    this.ledger = INITIAL_LEDGER.map((entry) => ({ ...entry }));
    this.latestReceipt = null;
    this.publicIdentity = null;
    this.draftClaim = "";
    this.draftDomain = "all";
    this.selectedFilter = "all";
    this.isVerifying = false;
    this.bound = false;
  }

  static siteState() {
    return {
      siteName: "OpenCite Verifier Node",
      protocol: "opencite-provenance/v2",
      signatureAlgorithm: "ECDSA-P256-SHA256",
      liveBackends: ["OpenAlex Works API", "Crossref Works API", "Curated Local Fallback"],
      today: new Date().toISOString().slice(0, 10),
      fallbackCorpusCount: CITATION_CORPUS.length,
      domains: [...VERIFICATION_DOMAINS],
      catalogSummary: CITATION_CORPUS.map((c) => ({
        id: c.id,
        title: c.title,
        year: c.year,
        domain: c.domain,
        doi: c.doi,
        isRetracted: Boolean(c.isRetracted)
      }))
    };
  }

  static factsIn(doc) {
    const readText = (selector) => {
      const el = doc.querySelector(selector);
      return el ? String(el.textContent || "").trim() : "";
    };
    const partnerEl = doc.querySelector("#partner-hub-link");
    return {
      mission: readText("#verifier-mission"),
      scoringPolicy: readText("#scoring-policy"),
      partnerHubName: partnerEl ? String(partnerEl.textContent || "").trim() : "SynthNet Research Hub",
      partnerHubUrl: partnerEl ? (partnerEl.href || partnerEl.getAttribute("href") || "https://synthnet-research-hub.vercel.app/") : "https://synthnet-research-hub.vercel.app/"
    };
  }

  getState() {
    return {
      ...VerifierPage.siteState(),
      version: this.version,
      issuerKeyId: this.publicIdentity ? this.publicIdentity.keyId : null,
      issuerFingerprint: this.publicIdentity ? this.publicIdentity.publicKeyFingerprint : null,
      draftClaim: this.draftClaim,
      draftDomain: this.draftDomain,
      latestReceipt: this.latestReceipt ? structuredClone(this.latestReceipt) : null,
      ledgerCount: this.ledger.length,
      recentLedger: this.ledger.slice(0, 5).map((e) => ({ ...e })),
      pageFacts: VerifierPage.factsIn(document)
    };
  }

  async getIssuerPublicKey() {
    const identity = await exportIssuerPublicIdentity();
    this.publicIdentity = identity;
    this.renderIdentityBar();
    return identity;
  }

  async verifyClaim(args) {
    const claim = args && typeof args.claim === "string" ? args.claim : "";
    const domain = args && typeof args.domain === "string" ? args.domain : "all";
    return verifyClaimAgainstCorpus(claim, domain);
  }

  async lookupCitation(args) {
    const query = args && typeof args.query === "string" ? args.query : "";
    return lookupCitationInCorpus(query);
  }

  async stageVerificationDraft(args) {
    const claim = args && typeof args.claim === "string" ? args.claim.trim() : "";
    const domain = args && typeof args.domain === "string" ? args.domain : "all";
    if (!VERIFICATION_DOMAINS.includes(domain)) {
      return {
        ok: false,
        field: "domain",
        reason: `Domain must be one of: ${VERIFICATION_DOMAINS.join(", ")}.`
      };
    }
    const result = await verifyClaimAgainstCorpus(claim, domain);
    if (!result.ok) {
      return { ok: false, field: "claim", reason: result.reason };
    }
    this.draftClaim = claim;
    this.draftDomain = domain;
    this.latestReceipt = result.receipt;
    this.version += 1;
    this.clearError();
    this.render();
    return {
      ok: true,
      version: this.version,
      receipt: structuredClone(this.latestReceipt)
    };
  }

  /**
   * Synchronous pre-check shared by site.js confirmation dialog and recordProvenanceReceipt.
   */
  checkRecordReceipt(args) {
    const expectedVersion = args ? args.expectedVersion : undefined;
    const claim = args && typeof args.claim === "string" ? args.claim.trim() : "";
    const receiptId = args && typeof args.receiptId === "string" ? args.receiptId.trim() : "";
    const reviewerNote = args && typeof args.reviewerNote === "string" ? args.reviewerNote.trim() : "";

    if (expectedVersion !== this.version) {
      return {
        ok: false,
        field: "expectedVersion",
        reason: `Page state changed (expected version ${this.version}, got ${expectedVersion}). Read website_get_verifier_state before recording.`
      };
    }
    if (claim.length < 4) {
      return {
        ok: false,
        field: "claim",
        reason: "Claim must be at least 4 characters long."
      };
    }
    if (!/^OC-RCPT-[A-Z0-9]{6,12}$/.test(receiptId)) {
      return {
        ok: false,
        field: "receiptId",
        reason: "Receipt ID must match format OC-RCPT-XXXXXXXX from a verified result."
      };
    }
    if (reviewerNote.length > 240) {
      return {
        ok: false,
        field: "reviewerNote",
        reason: "Reviewer note must be 240 characters or fewer."
      };
    }
    const duplicate = this.ledger.some((entry) => entry.receiptId === receiptId);
    if (duplicate) {
      return {
        ok: false,
        field: "receiptId",
        reason: `Receipt ${receiptId} is already recorded in the OpenCite ledger.`
      };
    }

    const matchedStaged = this.latestReceipt && this.latestReceipt.receiptId === receiptId
      ? this.latestReceipt
      : null;

    return {
      ok: true,
      claim,
      receiptId,
      reviewerNote: reviewerNote || "Recorded via OpenCite verifier.",
      verdict: matchedStaged ? matchedStaged.verdict : "verified",
      confidenceScore: matchedStaged ? matchedStaged.confidenceScore : 90,
      verificationSource: matchedStaged ? matchedStaged.verificationSource : "live-openalex-crossref",
      topSource: matchedStaged && matchedStaged.evidence[0] ? matchedStaged.evidence[0].citationId : "REGISTRY"
    };
  }

  recordProvenanceReceipt(args) {
    const check = this.checkRecordReceipt(args);
    if (!check.ok) {
      return check;
    }
    const ledgerEntry = {
      ledgerId: `OC-LOG-${String(this.ledger.length + 1).padStart(3, "0")}`,
      receiptId: check.receiptId,
      claim: check.claim,
      verdict: check.verdict,
      confidenceScore: check.confidenceScore,
      verificationSource: check.verificationSource,
      reviewerNote: check.reviewerNote,
      recordedAt: new Date().toISOString(),
      topSource: check.topSource
    };
    this.ledger.unshift(ledgerEntry);
    this.version += 1;
    this.clearError();
    this.render();
    return {
      ok: true,
      version: this.version,
      entry: { ...ledgerEntry }
    };
  }

  clearError() {
    const errEl = document.getElementById("verifier-error");
    if (errEl) {
      errEl.textContent = "";
    }
  }

  showError(message) {
    const errEl = document.getElementById("verifier-error");
    if (errEl) {
      errEl.textContent = message;
    }
  }

  bindUI() {
    if (this.bound) {
      return;
    }
    this.bound = true;

    const form = document.getElementById("verify-form");
    const claimInput = document.getElementById("claim-input");
    const domainSelect = document.getElementById("domain-select");
    const submitBtn = document.getElementById("verify-submit-btn");
    const recordBtn = document.getElementById("record-receipt-btn");
    const noteInput = document.getElementById("reviewer-note-input");
    const filterSelect = document.getElementById("corpus-domain-filter");
    const presetContainer = document.getElementById("quick-claim-presets");

    const runInteractiveVerify = async (claimText, domainVal) => {
      if (this.isVerifying) {
        return;
      }
      this.isVerifying = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Querying OpenAlex & Crossref…";
      }
      try {
        const res = await this.stageVerificationDraft({
          claim: claimText,
          domain: domainVal
        });
        if (!res.ok) {
          this.showError(res.reason);
        }
      } finally {
        this.isVerifying = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Verify & Sign Receipt";
        }
      }
    };

    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void runInteractiveVerify(
          claimInput ? claimInput.value : "",
          domainSelect ? domainSelect.value : "all"
        );
      });
    }

    if (recordBtn) {
      recordBtn.addEventListener("click", () => {
        if (!this.latestReceipt) {
          this.showError("Verify a claim or DOI first to generate a signed Provenance Receipt.");
          return;
        }
        const res = this.recordProvenanceReceipt({
          claim: this.latestReceipt.claim,
          receiptId: this.latestReceipt.receiptId,
          reviewerNote: noteInput ? noteInput.value : "",
          expectedVersion: this.version
        });
        if (!res.ok) {
          this.showError(res.reason);
        } else if (noteInput) {
          noteInput.value = "";
        }
      });
    }

    if (filterSelect) {
      filterSelect.addEventListener("change", () => {
        this.selectedFilter = filterSelect.value || "all";
        this.renderCorpus();
      });
    }

    if (presetContainer) {
      presetContainer.addEventListener("click", (event) => {
        const btn = event.target.closest ? event.target.closest("[data-preset-claim]") : null;
        if (!btn) {
          return;
        }
        const presetClaim = btn.getAttribute("data-preset-claim") || "";
        const presetDomain = btn.getAttribute("data-preset-domain") || "all";
        if (claimInput) {
          claimInput.value = presetClaim;
        }
        if (domainSelect) {
          domainSelect.value = presetDomain;
        }
        void runInteractiveVerify(presetClaim, presetDomain);
      });
    }

    this.render();
    void this.getIssuerPublicKey();
  }

  renderIdentityBar() {
    const keyEl = document.getElementById("issuer-key-id");
    if (keyEl && this.publicIdentity) {
      keyEl.textContent = `${this.publicIdentity.keyId} (${this.publicIdentity.publicKeyFingerprint.slice(0, 23)}…)`;
    }
  }

  render() {
    const claimInput = document.getElementById("claim-input");
    const domainSelect = document.getElementById("domain-select");
    const ledgerCountEl = document.getElementById("ledger-count");
    const corpusCountEl = document.getElementById("corpus-count");
    const versionEl = document.getElementById("state-version");

    if (claimInput && this.draftClaim && claimInput.value !== this.draftClaim) {
      claimInput.value = this.draftClaim;
    }
    if (domainSelect && this.draftDomain) {
      domainSelect.value = this.draftDomain;
    }
    if (ledgerCountEl) {
      ledgerCountEl.textContent = String(this.ledger.length);
    }
    if (corpusCountEl) {
      corpusCountEl.textContent = String(CITATION_CORPUS.length);
    }
    if (versionEl) {
      versionEl.textContent = `v${this.version}`;
    }

    this.renderIdentityBar();
    this.renderReceipt();
    this.renderLedger();
    this.renderCorpus();
  }

  renderReceipt() {
    const container = document.getElementById("receipt-output");
    const recordBtn = document.getElementById("record-receipt-btn");
    if (!container) {
      return;
    }
    if (!this.latestReceipt) {
      container.className = "receipt-box";
      container.textContent = "Submit any claim, citation paragraph, or DOI (10.xxxx/...) on the left to query live OpenAlex & Crossref registries and issue an ECDSA P-256 signed Provenance Receipt.";
      if (recordBtn) {
        recordBtn.disabled = true;
      }
      return;
    }
    if (recordBtn) {
      recordBtn.disabled = false;
    }
    const r = this.latestReceipt;
    const isDanger = r.verdict === "retracted" || r.verdict === "fabricated_doi";
    container.className = isDanger ? "receipt-box receipt-danger" : "receipt-box receipt-valid";
    container.textContent = "";

    if (isDanger) {
      const alertBanner = document.createElement("div");
      alertBanner.className = "danger-alert-banner";
      alertBanner.textContent = r.verdict === "retracted"
        ? "HIGH-RISK ALERT: RETRACTED PUBLICATION — DO NOT CITE AS EVIDENCE"
        : "HIGH-RISK ALERT: FABRICATED / NON-EXISTENT DOI (404 IN CROSSREF & OPENALEX)";
      container.append(alertBanner);
    }

    const header = document.createElement("div");
    header.className = "receipt-head";
    const idEl = document.createElement("span");
    idEl.className = isDanger ? "receipt-id text-danger" : "receipt-id";
    idEl.textContent = `${r.receiptId} | ${r.verdict.toUpperCase()} (Score: ${r.confidenceScore}/100) | Source: ${r.verificationSource}`;
    const timeEl = document.createElement("span");
    timeEl.className = "receipt-meta";
    timeEl.textContent = `${r.timestamp} | Digest: ${r.contentHash}`;
    const sigEl = document.createElement("span");
    sigEl.className = "receipt-meta";
    sigEl.textContent = `ECDSA P-256 Key: ${r.signature?.keyId || "unsigned"} | Sig: ${(r.signature?.value || "").slice(0, 36)}…`;
    header.append(idEl, timeEl, sigEl);

    const summary = document.createElement("p");
    summary.className = "receipt-summary";
    summary.textContent = r.summary;

    const list = document.createElement("ul");
    list.className = "evidence-list";
    for (const ev of r.evidence) {
      const li = document.createElement("li");
      li.className = ev.isRetracted ? "evidence-item evidence-retracted" : "evidence-item";
      const titleLine = document.createElement("div");
      titleLine.className = "evidence-title";
      const link = document.createElement("a");
      link.href = ev.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `[${ev.citationId}] ${ev.title} (${ev.year || "n.d."})`;
      titleLine.append(link);

      const meta = document.createElement("div");
      meta.className = "evidence-meta";
      const cites = typeof ev.citedByCount === "number" ? ` | Cited by: ${ev.citedByCount}` : "";
      const retractTag = ev.isRetracted ? " | STATUS: RETRACTED" : "";
      meta.textContent = `${ev.authors} | ${ev.venue} | DOI: ${ev.doi || "N/A"}${cites}${retractTag}`;

      const excerpt = document.createElement("p");
      excerpt.className = "evidence-excerpt";
      excerpt.textContent = ev.excerpt;

      li.append(titleLine, meta, excerpt);
      list.append(li);
    }

    const rawDetails = document.createElement("details");
    rawDetails.className = "raw-json-details";
    const rawSummary = document.createElement("summary");
    rawSummary.textContent = "Inspect signed Provenance Receipt JSON (FIPS 180-4 SHA-256 + ECDSA P-256)";
    const rawPre = document.createElement("pre");
    rawPre.textContent = JSON.stringify(r, null, 2);
    rawDetails.append(rawSummary, rawPre);

    container.append(header, summary, list, rawDetails);
  }

  renderLedger() {
    const tbody = document.getElementById("ledger-rows");
    if (!tbody) {
      return;
    }
    tbody.textContent = "";
    for (const entry of this.ledger) {
      const tr = document.createElement("tr");
      const cells = [
        entry.ledgerId,
        entry.receiptId,
        entry.verdict.toUpperCase(),
        `${entry.confidenceScore}/100`,
        entry.verificationSource || "local-fallback",
        entry.topSource,
        entry.claim,
        entry.recordedAt.slice(0, 19).replace("T", " ")
      ];
      for (const value of cells) {
        const td = document.createElement("td");
        td.textContent = value;
        tr.append(td);
      }
      tbody.append(tr);
    }
  }

  renderCorpus() {
    const list = document.getElementById("corpus-list");
    if (!list) {
      return;
    }
    list.textContent = "";
    const filtered = this.selectedFilter === "all"
      ? CITATION_CORPUS
      : CITATION_CORPUS.filter((c) => c.domain === this.selectedFilter);

    for (const item of filtered) {
      const article = document.createElement("article");
      article.className = item.isRetracted ? "corpus-row corpus-row-retracted" : "corpus-row";

      const titleRow = document.createElement("div");
      titleRow.className = "corpus-row-head";
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `${item.id}: ${item.title}`;
      const meta = document.createElement("span");
      meta.className = "corpus-row-meta";
      meta.textContent = `${item.year} | ${item.domain} | DOI ${item.doi} | Citations: ${item.citedByCount ?? 0}${item.isRetracted ? " | RETRACTED" : ""}`;
      titleRow.append(link, meta);

      const claimP = document.createElement("p");
      claimP.className = "corpus-row-claim";
      claimP.textContent = item.claims[0];

      article.append(titleRow, claimP);
      list.append(article);
    }
  }
}

export class App {
  static page = new VerifierPage();
}

if (typeof document !== "undefined") {
  App.page.bindUI();
}
