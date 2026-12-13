// Local-only website actions for OpenCite Verifier Node.
import { App } from "./js/verifier-app.js";
import { VERIFICATION_DOMAINS } from "./js/citation-corpus.js";

export function registerActions(actions) {
  actions.register({
    name: "get_verifier_state",
    description: "Read the OpenCite verifier state: live OpenAlex/Crossref integration metadata, issuer ECDSA P-256 key ID, fallback citation catalog, current version counter, latest staged receipt, ledger entries, and page facts including the SynthNet Research Hub link. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    },
    execute() {
      return App.page.getState();
    }
  });

  actions.register({
    name: "get_issuer_public_key",
    description: "Read OpenCite's public ECDSA P-256 JWK and SHA-256 key fingerprint so callers can independently verify signed Provenance Receipts using Web Crypto. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    },
    execute() {
      return App.page.getIssuerPublicKey();
    }
  });

  actions.register({
    name: "verify_claim",
    description: "Verify a scientific claim, citation string, or DOI (10.xxxx/...) against live OpenAlex and Crossref registries (with local fallback), detect fabricated 404 DOIs and formally retracted papers, and return an ECDSA P-256 signed Provenance Receipt. Changes nothing on the page.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["claim"],
      properties: {
        claim: {
          type: "string",
          minLength: 4,
          maxLength: 800,
          description: "The claim, citation paragraph, paper title, or DOI to verify."
        },
        domain: {
          type: "string",
          enum: VERIFICATION_DOMAINS,
          description: "Optional domain filter (all, agentic-web, llm-reliability, open-science, biomedical-audit)."
        }
      }
    },
    execute(args) {
      return App.page.verifyClaim(args);
    }
  });

  actions.register({
    name: "lookup_citation",
    description: "Look up bibliographic metadata, citation counts, retraction status, Open Access links, and APA reference string by DOI, citation ID, author, or keyword via live OpenAlex/Crossref or local fallback. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 300,
          description: "DOI, citation ID, author name, or title keyword to look up."
        }
      }
    },
    execute(args) {
      return App.page.lookupCitation(args);
    }
  });

  actions.register({
    name: "stage_verification_draft",
    description: "Fill the page's verification workbench with a claim or DOI, query OpenAlex/Crossref, and display the signed Provenance Receipt on screen. Call this only when the visitor asks to inspect or stage a claim on the page.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["claim"],
      properties: {
        claim: {
          type: "string",
          minLength: 4,
          maxLength: 800,
          description: "The claim or DOI to stage in the page's verification panel."
        },
        domain: {
          type: "string",
          enum: VERIFICATION_DOMAINS,
          description: "Optional domain filter for the staged verification."
        }
      }
    },
    execute(args) {
      return App.page.stageVerificationDraft(args);
    }
  });

  actions.register({
    name: "record_provenance_receipt",
    description: "Permanently record a signed Provenance Receipt into the OpenCite ledger on this page. Always read website_get_verifier_state in the same turn to pass the latest expectedVersion.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["claim", "receiptId", "expectedVersion"],
      properties: {
        claim: {
          type: "string",
          minLength: 4,
          maxLength: 800,
          description: "The verified claim text."
        },
        receiptId: {
          type: "string",
          minLength: 10,
          maxLength: 32,
          description: "Receipt ID returned by website_verify_claim (format OC-RCPT-XXXXXXXX)."
        },
        reviewerNote: {
          type: "string",
          maxLength: 240,
          description: "Optional short audit note from the visitor."
        },
        expectedVersion: {
          type: "integer",
          minimum: 1,
          description: "Latest state version from website_get_verifier_state in this turn."
        }
      }
    },
    execute(args) {
      return App.page.recordProvenanceReceipt(args);
    }
  });
}
