// Shared read actions exposed by SynthNet Research Hub through its Action Bridge.
import { RESEARCH_PRESETS } from "../js/research-demos.js";
import { ResearchHubPage } from "../js/hub-app.js";
import { trustedHtml } from "../runtime/trusted-types.js";

class SynthNetBridgeActions {
  static CALLERS = ["*"];
  static PAGE = new URL("../index.html", import.meta.url).href;

  static registerActions(actions) {
    actions.register({
      name: "get_hub_state",
      description: "Read SynthNet Research Hub public research audit topics, peer verifier link, and page facts. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: SynthNetBridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: SynthNetBridgeActions.readState
    });

    actions.register({
      name: "search_research_briefs",
      description: "Search SynthNet built-in research audit topics by keyword, DOI, or domain. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: SynthNetBridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "Keyword, DOI, or domain to search."
          }
        }
      },
      execute(args) {
        const q = String(args.query || "").trim().toLowerCase();
        const presets = RESEARCH_PRESETS.filter((p) =>
          `${p.title} ${p.domain} ${p.question} ${p.claims.join(" ")}`.toLowerCase().includes(q)
        ).map((p) => ({
          id: p.id,
          title: p.title,
          domain: p.domain,
          question: p.question
        }));
        return { ok: true, query: args.query, presets };
      }
    });
  }

  static async readState() {
    let pageFacts = {
      mission: "Open scientific synthesis workbench that cross-verifies DOIs and retractions via OpenCite Verifier Node with Web Crypto ECDSA P-256 verification."
    };
    if (typeof DOMParser !== "undefined") {
      try {
        const page = await SynthNetBridgeActions.readPage(SynthNetBridgeActions.PAGE);
        pageFacts = ResearchHubPage.factsIn(page);
      } catch (_err) {
        // Keep fallback metadata.
      }
    }
    return {
      ...ResearchHubPage.siteState(),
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

export const registerActions = SynthNetBridgeActions.registerActions;
