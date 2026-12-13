// Shared read actions exposed to partner agent websites through the OpenCite Action Bridge.
// Runs in a hidden frame on OpenCite's origin, sharing the origin's ECDSA P-256 signing identity.
import {
  VERIFICATION_DOMAINS,
  exportIssuerPublicIdentity,
  lookupCitationInCorpus,
  verifyClaimAgainstCorpus
} from "../js/citation-corpus.js";
import { VerifierPage } from "../js/verifier-app.js";
import { trustedHtml } from "../runtime/trusted-types.js";

class OpenCiteBridgeActions {
  static CALLERS = ["*"];
  static PAGE = new URL("../index.html", import.meta.url).href;

  static registerActions(actions) {
    actions.register({
      name: "get_verifier_state",
      description: "Read the OpenCite verifier state: live OpenAlex/Crossref integration metadata, fallback citation catalog, supported domains, and page facts. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: OpenCiteBridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: OpenCiteBridgeActions.readState
    });

    actions.register({
      name: "get_issuer_public_key",
      description: "Read OpenCite's public ECDSA P-256 JWK and SHA-256 key fingerprint so partner sites can independently verify signed Provenance Receipts. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: OpenCiteBridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute() {
        return exportIssuerPublicIdentity();
      }
    });

    actions.register({
      name: "verify_claim",
      description: "Verify a scientific claim, citation string, or DOI (10.xxxx/...) against live OpenAlex and Crossref registries (with local fallback), detect fabricated 404 DOIs and retracted papers, and return an ECDSA P-256 signed Provenance Receipt. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: OpenCiteBridgeActions.CALLERS,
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
        return verifyClaimAgainstCorpus(args.claim, args.domain || "all");
      }
    });

    actions.register({
      name: "lookup_citation",
      description: "Look up bibliographic metadata, citation counts, retraction status, Open Access links, and APA reference string by DOI, citation ID, author, or keyword. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: OpenCiteBridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 300,
            description: "DOI, citation ID, author name, or keyword to look up."
          }
        }
      },
      execute(args) {
        return lookupCitationInCorpus(args.query);
      }
    });
  }

  static async readState() {
    let pageFacts = {
      mission: "Live bibliographic verification against OpenAlex and Crossref with Web Crypto ECDSA P-256 signed Provenance Receipts.",
      scoringPolicy: "Flags retracted papers and fabricated 404 DOIs with zero confidence score; signs every receipt with FIPS 180-4 SHA-256 and ECDSA P-256."
    };
    if (typeof DOMParser !== "undefined") {
      try {
        const page = await OpenCiteBridgeActions.readPage(OpenCiteBridgeActions.PAGE);
        pageFacts = VerifierPage.factsIn(page);
      } catch (_err) {
        // Keep fallback metadata above.
      }
    }
    const identity = await exportIssuerPublicIdentity();
    return {
      ...VerifierPage.siteState(),
      issuerKeyId: identity.keyId,
      issuerFingerprint: identity.publicKeyFingerprint,
      pageFacts
    };
  }

  static async readPage(url) {
    if (typeof DOMParser === "undefined") {
      throw new Error("Reading the site's page needs a browser.");
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The site's page answered ${response.status}.`);
    }
    const page = new DOMParser().parseFromString(trustedHtml(await response.text()), "text/html");
    const base = page.createElement("base");
    base.href = url;
    page.head.prepend(base);
    return page;
  }
}

export const registerActions = OpenCiteBridgeActions.registerActions;
