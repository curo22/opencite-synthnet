// Local-only website actions for SynthNet Research Hub.
import { App } from "./js/hub-app.js";

const HUB_DOMAINS = ["agentic-web", "llm-reliability", "open-science", "biomedical-audit", "all"];

export function registerActions(actions) {
  actions.register({
    name: "get_hub_state",
    description: "Read the SynthNet Research Hub state: adversarial audit and open-science presets, current draft status, version counter, archived brief count, and page facts including the OpenCite Verifier Node link. Changes nothing.",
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
    name: "search_research_briefs",
    description: "Search SynthNet built-in research audit presets and archived briefs by keyword, DOI, or domain. Changes nothing.",
    effect: "read",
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
      return App.page.searchResearchBriefs(args);
    }
  });

  actions.register({
    name: "draft_synthesis_report",
    description: "Write a synthesized research report draft backed by signed OpenCite receipt IDs into the workbench preview panel. Call this only when the visitor asks to draft or display a report on the page.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "summary"],
      properties: {
        title: {
          type: "string",
          minLength: 4,
          maxLength: 160,
          description: "Title of the research synthesis draft."
        },
        summary: {
          type: "string",
          minLength: 10,
          maxLength: 2400,
          description: "Synthesized report text with inline citations and retraction/fabrication quarantine notes."
        },
        domain: {
          type: "string",
          enum: HUB_DOMAINS,
          description: "Research domain label."
        },
        receiptIds: {
          type: "array",
          maxItems: 10,
          items: { type: "string" },
          description: "List of ECDSA-verified OpenCite Provenance Receipt IDs backing this draft."
        }
      }
    },
    execute(args) {
      return App.page.draftSynthesisReport(args);
    }
  });

  actions.register({
    name: "publish_verified_brief",
    description: "Permanently publish and archive a verified research brief linked to signed OpenCite Provenance Receipt IDs. Always read website_get_hub_state in the same turn to pass the latest expectedVersion.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "receiptIds", "expectedVersion"],
      properties: {
        title: {
          type: "string",
          minLength: 4,
          maxLength: 160,
          description: "Title of the verified brief to publish."
        },
        domain: {
          type: "string",
          enum: HUB_DOMAINS,
          description: "Research domain."
        },
        receiptIds: {
          type: "array",
          minItems: 1,
          maxItems: 10,
          items: { type: "string" },
          description: "One or more OpenCite Provenance Receipt IDs (OC-RCPT-XXXXXXXX)."
        },
        expectedVersion: {
          type: "integer",
          minimum: 1,
          description: "Latest state version from website_get_hub_state in this turn."
        }
      }
    },
    execute(args) {
      return App.page.publishVerifiedBrief(args);
    }
  });
}
