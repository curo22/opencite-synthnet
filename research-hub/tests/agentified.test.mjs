// Integration, Tamper Simulation & Peer Inspector tests for SynthNet Research Hub (Site B) — 12 cases.
// Run: node --test "research-hub/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall, runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import {
  exportIssuerPublicIdentity,
  inspectAgenticPeer,
  resetMemoryIssuerKeyPair,
  signProvenanceReceipt,
  verifyProvenanceReceipt
} from "../js/trust-kit.js";
import { PEER_NETWORK_URL, PEER_VERIFIER_ORIGIN, RESEARCH_PRESETS } from "../js/research-demos.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

const NETWORK_NAME = "synthnet_research_hub";
const BASE = "http://localhost:8081";
const CALL_BUDGET = 16000;

const indexHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(indexHtml, `${BASE}/`);
globalThis.Option = StubOption;

const { App } = await import("../js/hub-app.js");
const { registerActions } = await import("../site-actions.js");
const { AssistantMount } = await import("../site.js");

async function loadSite() {
  const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  return { config, manifest, network: new AgentNetwork(config, NETWORK_NAME) };
}

function scope() {
  return { base: BASE, network: NETWORK_NAME };
}

async function makeRegistry() {
  const registry = new ActionRegistry();
  await registerActions({ register: registry.register.bind(registry, scope()) });
  return registry;
}

function makeCtx(loaded, registry, model, confirm) {
  return {
    network: loaded.network,
    manifest: loaded.manifest,
    actions: registry,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: loaded.network.findFrontMan(),
    history: [],
    llm: model,
    confirmWebsiteActions: confirm
  };
}

async function getTool(loaded, ctx, name) {
  const spec = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  const table = await buildToolTable(ctx, spec, [], null);
  return table.toolByName.get(`website_${name}`);
}

async function readState(registry) {
  const entry = registry.catalog(scope()).find((e) => e.name === "get_hub_state");
  const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: {} });
  const receipts = await registry.execute(plan, async () => true, "test-read");
  return receipts[0].result;
}

test("B1: network passes validation, declares partner OpenCite, and keeps partner_rules", async () => {
  const loaded = await loadSite();
  assert.deepEqual(validateNetwork(loaded.network).errors, []);
  assert.equal(loaded.network.findFrontMan(), loaded.manifest.networks[0].front_man);
  assert.equal(loaded.manifest.peer_policy.mode, "closed");
  assert.ok(loaded.manifest.allowed_peers.includes(new URL(PEER_VERIFIER_ORIGIN).origin));
  const front = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  assert.ok(front.tools.includes(PEER_NETWORK_URL));
  assert.ok(front.instructions.includes("Partner tools ask another site's assistant"));
  assert.ok(front.instructions.includes("always give its link from website_get_hub_state"));
});

test("B2: manifest actions match registered local-only and bridge actions", async () => {
  const loaded = await loadSite();
  const registry = await makeRegistry();
  const registered = new Map(registry.catalog(scope()).map((e) => [e.name, e]));
  for (const name of loaded.manifest.actions.agentTools) {
    assert.ok(registered.has(name), `Missing registered action: ${name}`);
    assert.equal(registered.get(name).availability, "local-only");
    if (registered.get(name).effect === "write") {
      assert.ok(registered.get(name).description.includes("only when the visitor asks"));
    }
  }
});

test("B3: Zero-Trust Consent Gate is enabled by default (autoConsent is false and HTML checkbox is unchecked)", () => {
  assert.equal(App.page.autoConsent, false, "autoConsent must default to false so judges see the Zero-Trust Consent Gate");
  const toggleTag = /<input[^>]*id="auto-consent-toggle"[^>]*>/i.exec(indexHtml);
  assert.ok(toggleTag, "Missing #auto-consent-toggle in index.html");
  assert.ok(!/\bchecked\b/i.test(toggleTag[0]), "#auto-consent-toggle must not have checked attribute by default");
});

test("B4: adversarial demo presets include both fabricated DOI and real retracted Lancet DOIs", () => {
  const allClaims = RESEARCH_PRESETS.flatMap((p) => p.claims).join(" ");
  assert.ok(allClaims.includes("10.1038/s41586-025-99999-x"), "Must include fabricated Nature DOI trap");
  assert.ok(allClaims.includes("10.1016/S0140-6736(20)31180-6"), "Must include retracted Surgisphere Lancet 2020 DOI");
  assert.ok(allClaims.includes("10.1016/S0140-6736(97)11096-0"), "Must include retracted Wakefield Lancet 1998 DOI");
});

test("B5: search_research_briefs runs through scripted model within call budget", async () => {
  const loaded = await loadSite();
  const registry = await makeRegistry();
  const model = new ScriptedModel([
    {
      tool: "website_search_research_briefs",
      arguments: { query: "Retracted" }
    },
    { text: "Found adversarial retraction audit preset." }
  ]);
  const ctx = makeCtx(loaded, registry, model, async () => true);
  const res = await runAgent(ctx, ctx.frontMan, "Find retraction audit presets", null, []);
  assert.equal(model.toolResults(1)[0].status, "succeeded");
  assert.ok(model.toolResults(1)[0].result.presets.length >= 1);
  assert.ok(res.text.includes("Found"));
  const sent = model.calls[0];
  assert.ok(sent.messages[0].content.length + JSON.stringify(sent.tools).length <= CALL_BUDGET);
});

test("B6: draft_synthesis_report updates workbench state and increments version", async () => {
  const loaded = await loadSite();
  const registry = await makeRegistry();
  const ctx = makeCtx(loaded, registry, new ScriptedModel([]), async () => true);
  const draftTool = await getTool(loaded, ctx, "draft_synthesis_report");
  const before = await readState(registry);

  const draftRes = await dispatchToolCall(ctx, draftTool, {
    title: "Cross-Site Cryptographic Provenance Study",
    summary: "SynthNet cross-verified citation integrity claims against OpenCite [1].",
    domain: "biomedical-audit",
    receiptIds: ["OC-RCPT-1234ABCD"]
  }, null, []);
  assert.equal(draftRes.status, "succeeded");
  assert.equal(draftRes.result.ok, true);
  assert.equal((await readState(registry)).version, before.version + 1);
});

test("B7: publish_verified_brief is hidden without confirmation callback and cancelled on decline", async () => {
  const loaded = await loadSite();
  const registry = await makeRegistry();

  const noConfirmCtx = makeCtx(loaded, registry, new ScriptedModel([]), undefined);
  assert.equal(await getTool(loaded, noConfirmCtx, "publish_verified_brief"), undefined);

  const current = await readState(registry);
  const declineCtx = makeCtx(loaded, registry, new ScriptedModel([]), async () => false);
  const pubTool = await getTool(loaded, declineCtx, "publish_verified_brief");
  const cancelRes = await dispatchToolCall(declineCtx, pubTool, {
    title: "Cross-Site Cryptographic Provenance Study",
    domain: "biomedical-audit",
    receiptIds: ["OC-RCPT-1234ABCD"],
    expectedVersion: current.version
  }, null, []);
  assert.equal(cancelRes.status, "cancelled");
  assert.equal((await readState(registry)).archivedCount, current.archivedCount);
});

test("B8: publish_verified_brief enforces expectedVersion optimistic lock and valid receipt ID format", async () => {
  const registry = await makeRegistry();
  const current = await readState(registry);

  const badReceiptDialog = AssistantMount.dialogContent({
    action: "publish_verified_brief",
    origin: BASE,
    effect: "irreversible",
    arguments: {
      title: "Cross-Site Cryptographic Provenance Study",
      receiptIds: ["INVALID-ID"],
      expectedVersion: current.version
    }
  });
  assert.ok(badReceiptDialog.refusal);

  const staleDialog = AssistantMount.dialogContent({
    action: "publish_verified_brief",
    origin: BASE,
    effect: "irreversible",
    arguments: {
      title: "Cross-Site Cryptographic Provenance Study",
      receiptIds: ["OC-RCPT-1234ABCD"],
      expectedVersion: current.version + 42
    }
  });
  assert.ok(staleDialog.refusal.includes("expected version"));
});

test("B9: MITM Tamper Simulation flips ECDSA signature to INVALID, blocks brief publication, and restores cleanly", async () => {
  resetMemoryIssuerKeyPair();
  const identity = await exportIssuerPublicIdentity();
  const signedRetracted = await signProvenanceReceipt({
    claim: "Retracted Lancet COVID-19 registry paper (doi:10.1016/S0140-6736(20)31180-6)",
    extractedDoi: "10.1016/S0140-6736(20)31180-6",
    domain: "biomedical-audit",
    verdict: "retracted",
    confidenceScore: 0,
    isRetracted: true,
    verificationSource: "live-openalex-crossref",
    timestamp: "2026-12-13T14:00:00.000Z",
    evidence: []
  });

  const initialVerify = await verifyProvenanceReceipt(signedRetracted, identity.publicJwk);
  assert.equal(initialVerify.valid, true);

  App.page.receiptStates = [{
    receipt: structuredClone(signedRetracted),
    originalReceipt: structuredClone(signedRetracted),
    verification: initialVerify,
    issuerPublicJwk: identity.publicJwk,
    tampered: false,
    tamperedFields: []
  }];
  App.page.currentDraft = {
    title: "Tamper Defense Draft",
    question: "Tamper test",
    domain: "biomedical-audit",
    generatedAt: new Date().toISOString(),
    modeLabel: "Instant Demo",
    sections: [{ heading: "Section 1", body: "Citation [1]" }],
    receiptIds: [signedRetracted.receiptId]
  };

  // Trigger MITM Tamper: attempts to flip "retracted" -> "verified" and score 0 -> 99
  await App.page.toggleTamperSimulation(0);
  assert.equal(App.page.receiptStates[0].tampered, true);
  assert.equal(App.page.receiptStates[0].receipt.verdict, "verified");
  assert.equal(App.page.receiptStates[0].verification.valid, false);
  assert.equal(App.page.receiptStates[0].verification.signatureValid, false);

  // Publishing while tampered must be refused
  const blockedPublish = App.page.checkPublishBrief({
    title: "Tamper Defense Draft",
    receiptIds: [signedRetracted.receiptId],
    expectedVersion: App.page.version
  });
  assert.equal(blockedPublish.ok, false);
  assert.ok(blockedPublish.reason.includes("tampered"));

  // Restore original receipt -> ECDSA verification returns valid: true
  await App.page.toggleTamperSimulation(0);
  assert.equal(App.page.receiptStates[0].tampered, false);
  assert.equal(App.page.receiptStates[0].receipt.verdict, "retracted");
  assert.equal(App.page.receiptStates[0].verification.valid, true);

  const allowedPublish = App.page.checkPublishBrief({
    title: "Tamper Defense Draft",
    receiptIds: [signedRetracted.receiptId],
    expectedVersion: App.page.version
  });
  assert.equal(allowedPublish.ok, true);
});

test("B10: Live Agentic Peer Inspector audits OpenCite manifest, CORS, network graph, bridge, and ECDSA key", async () => {
  const peerManifest = JSON.parse(await readFile(new URL("../../verifier-node/agent-manifest.json", import.meta.url), "utf8"));
  const peerNetwork = JSON.parse(await readFile(new URL("../../verifier-node/opencite_verifier.network.json", import.meta.url), "utf8"));
  const peerIdentity = await exportIssuerPublicIdentity();

  const mockFetch = async (url) => {
    const headers = { "access-control-allow-origin": "*" };
    if (url.endsWith("/agent-manifest.json")) {
      return new Response(JSON.stringify(peerManifest), { status: 200, headers });
    }
    if (url.endsWith("/opencite_verifier.network.json")) {
      return new Response(JSON.stringify(peerNetwork), { status: 200, headers });
    }
    if (url.endsWith("/links.json") || url.endsWith("/.well-known/nsdeploy.json")) {
      return new Response(JSON.stringify({ version: 1 }), { status: 200, headers });
    }
    return new Response("Not Found", { status: 404, headers });
  };

  const report = await inspectAgenticPeer("http://127.0.0.1:8080/opencite_verifier", {
    fetchImpl: mockFetch,
    probeBridge: async () => ({
      catalog: [
        { name: "get_verifier_state", effect: "read" },
        { name: "get_issuer_public_key", effect: "read" },
        { name: "verify_claim", effect: "read" },
        { name: "lookup_citation", effect: "read" }
      ],
      publicIdentity: peerIdentity
    })
  });

  assert.equal(report.overallStatus, "PASS");
  assert.equal(report.networkName, "opencite_verifier");
  assert.equal(report.passedCount, report.totalCount);
  assert.ok(report.checks.some((c) => c.id === "cryptographic_identity" && c.status === "PASS"));
});

test("B11: Live Agentic Peer Inspector reports FAIL on malformed URL or unreachable manifest", async () => {
  const badUrlReport = await inspectAgenticPeer("not-a-valid-url");
  assert.equal(badUrlReport.overallStatus, "FAIL");

  const missingManifestReport = await inspectAgenticPeer("https://broken.example/no_such_net", {
    fetchImpl: async () => new Response("Not Found", { status: 404 })
  });
  assert.equal(missingManifestReport.overallStatus, "FAIL");
});

test("B12: BYOK configuration switches mode when API key is provided and reverts to demo mode on clear", () => {
  App.page.saveByokConfig({
    providerId: "otari",
    baseUrl: "https://api.otari.ai/api/v1",
    model: "alibaba/qwen3.8-flash",
    apiKey: "otk_test_ephemeral_key"
  });
  assert.equal(App.page.mode, "byok");
  assert.equal(App.page.byok.model, "alibaba/qwen3.8-flash");

  App.page.clearByokConfig();
  assert.equal(App.page.mode, "demo");
  assert.equal(App.page.byok.apiKey, "");
});

test("B13: Peer Inspector resolves network URL parent folder first without triggering cross-origin 404 TypeError", async () => {
  const peerManifest = JSON.parse(await readFile(new URL("../../verifier-node/agent-manifest.json", import.meta.url), "utf8"));
  const peerNetwork = JSON.parse(await readFile(new URL("../../verifier-node/opencite_verifier.network.json", import.meta.url), "utf8"));
  const requestedUrls = [];

  const strictBrowserMockFetch = async (url) => {
    requestedUrls.push(url);
    if (url.includes("/opencite_verifier/agent-manifest.json")) {
      throw new TypeError("Failed to fetch (simulated browser CORS block on non-existent 404 subpath)");
    }
    const headers = { "access-control-allow-origin": "*" };
    if (url === "http://127.0.0.1:8080/agent-manifest.json") {
      return new Response(JSON.stringify(peerManifest), { status: 200, headers });
    }
    if (url === "http://127.0.0.1:8080/opencite_verifier.network.json") {
      return new Response(JSON.stringify(peerNetwork), { status: 200, headers });
    }
    if (url === "http://127.0.0.1:8080/links.json" || url === "http://127.0.0.1:8080/.well-known/nsdeploy.json") {
      return new Response(JSON.stringify({ version: 1 }), { status: 200, headers });
    }
    if (url === "http://127.0.0.1:8080/bridge/action-bridge.html") {
      return new Response("<html></html>", { status: 200 });
    }
    throw new TypeError(`Unexpected URL fetched: ${url}`);
  };

  const report = await inspectAgenticPeer("http://127.0.0.1:8080/opencite_verifier", {
    fetchImpl: strictBrowserMockFetch
  });
  assert.equal(report.overallStatus, "PASS");
  assert.ok(!requestedUrls.some((u) => u.includes("/opencite_verifier/agent-manifest.json")));
});
