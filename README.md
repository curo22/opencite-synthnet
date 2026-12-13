# OpenCite & SynthNet — Cryptographic Citation Audit & Cross-Origin Scientific Synthesis on the Worldwide Agentic Web

Built on Cognizant AI Labs' [Worldwide Agentic Web MVP Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web), this repository delivers two independently deployable, pure-static Agentic Websites that discover and invoke each other directly in the visitor's browser—with zero backend servers, live scholarly registry verification, and Web Crypto ECDSA P-256 cryptographic provenance:

1. **Site A (`verifier-node` — OpenCite Verifier Node)**:
   - Real-time citation and claim auditor connecting directly from the browser to **OpenAlex** and **Crossref** public APIs via CORS-safe simple `GET` requests (backed by a curated offline snapshot).
   - Catches **LLM-hallucinated 404 DOIs (`fabricated_doi`)** and **formally retracted publications (`retracted`, e.g., Surgisphere/Wakefield *Lancet* retractions)** before they pollute downstream research syntheses.
   - Signs every issued `Provenance Receipt` using **FIPS 180-4 SHA-256** canonical JSON digests and **Web Crypto ECDSA P-256** keys, exposing its public verification JWK cross-origin via Action Bridge (`get_issuer_public_key`).
2. **Site B (`research-hub` — SynthNet Research Hub)**:
   - Cross-origin scientific synthesis workbench featuring a default-active **Zero-Trust Consent Gate**, real-time **Agent Protocol & Cryptographic Topology** telemetry, **Instant Demo Mode** (no API key required), and **BYOK Live LLM Mode** (Mozilla Otari, OpenRouter, OpenAI, or custom OpenAI-compatible gateways).
   - Independently fetches Site A's ECDSA P-256 public JWK over `nsdeploy` Action Bridge and verifies every receipt inside Site B's browser context via `crypto.subtle.verify`, complete with an interactive **Tamper Test (MITM Attack Simulation)** button on every receipt card.
   - Includes a community-reusable **Live Agentic Peer Inspector** diagnostic tool that audits any external Agentic Website URL for manifest compliance, CORS headers, portable network graph validity, Action Bridge handshake, and cryptographic identity.

---

## Reuse `opencite-trust-kit.js` in Your Own Agentic Website (10-Line Quickstart)

Drop [`shared/opencite-trust-kit.js`](./shared/opencite-trust-kit.js) (zero dependencies, browser + Node >= 22 compatible) into any static Agentic Website to add ECDSA P-256 receipt signing, cross-origin verification, and peer compliance auditing:

```js
import { exportIssuerPublicIdentity, signProvenanceReceipt, verifyProvenanceReceipt, inspectAgenticPeer } from "./opencite-trust-kit.js";

// 1. Sign a deterministic receipt on the Verifier site (persists P-256 keypair per origin)
const signed = await signProvenanceReceipt({ claim: "DOI 10.1038/sdata.2016.18 is valid", verdict: "verified", confidenceScore: 96 });
const { publicJwk } = await exportIssuerPublicIdentity();

// 2. Independently verify on any Caller site (rejects any 1-byte MITM mutation)
const check = await verifyProvenanceReceipt(signed, publicJwk); // -> { valid: true, hashMatches: true, signatureValid: true }

// 3. Run a 6-point Worldwide Agentic Web compliance & CORS audit against any peer URL
const audit = await inspectAgenticPeer("http://127.0.0.1:8080/opencite_verifier");
```

---

## Local Dual-Site Preview

Serve Site A and Site B on distinct loopback hostnames (`127.0.0.1` vs `localhost`) using the official `serve_site.mjs` script so CORS headers are attached to public artifacts and loopback BYOK cookies stay isolated per origin:

```powershell
# Terminal 1 — Start Site A (OpenCite Verifier Node) on 127.0.0.1:8080
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\serve_site.mjs" "d:\saishi\open-agentic-web-hack\project\verifier-node" --port 8080 --open-as 127.0.0.1

# Terminal 2 — Start Site B (SynthNet Research Hub) on localhost:8081
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\serve_site.mjs" "d:\saishi\open-agentic-web-hack\project\research-hub" --port 8081 --open-as localhost
```

Open in your browser:
- **Site B (Primary Demo Workbench & Peer Inspector)**: `http://localhost:8081/`
- **Site A (Standalone Citation Verifier & Signer)**: `http://127.0.0.1:8080/`

---

## Automated Official Conformance & Test Suite (25+ Tests)

```powershell
# 1. Compile HOCON -> .network.json, discovery files, and Action Bridge manifests
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\build_network.mjs" "d:\saishi\open-agentic-web-hack\project\verifier-node\opencite_verifier.hocon" --manifest "d:\saishi\open-agentic-web-hack\project\verifier-node\agent-manifest.json"
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\build_network.mjs" "d:\saishi\open-agentic-web-hack\project\research-hub\synthnet_research_hub.hocon" --manifest "d:\saishi\open-agentic-web-hack\project\research-hub\agent-manifest.json"

# 2. Run strict static conformance checks (--check)
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\build_network.mjs" "d:\saishi\open-agentic-web-hack\project\verifier-node\opencite_verifier.hocon" --manifest "d:\saishi\open-agentic-web-hack\project\verifier-node\agent-manifest.json" --check
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\build_network.mjs" "d:\saishi\open-agentic-web-hack\project\research-hub\synthnet_research_hub.hocon" --manifest "d:\saishi\open-agentic-web-hack\project\research-hub\agent-manifest.json" --check

# 3. Run engineering test suite (>= 25 unit + cryptographic + integration tests)
node --test "d:\saishi\open-agentic-web-hack\project\verifier-node\tests\*.test.mjs"
node --test "d:\saishi\open-agentic-web-hack\project\research-hub\tests\*.test.mjs"

# 4. Run live cross-origin partner protocol checks (with both servers running)
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\check_partner.mjs" "http://127.0.0.1:8080/opencite_verifier" --origin "http://localhost:8081"
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\check_partner.mjs" "http://127.0.0.1:8080/opencite_verifier"
node "d:\saishi\open-agentic-web-hack\agentic-web\skills\agentify-website\scripts\check_partner.mjs" "http://localhost:8081/synthnet_research_hub"
```

---

## Deploying to GitHub Pages or Vercel

Both `verifier-node/` and `research-hub/` are self-contained static bundles (each carries its own `js/trust-kit.js` and unchanged `runtime/`):

1. Deploy `verifier-node/` to GitHub Pages or Vercel to obtain its public HTTPS URL (e.g., `https://<org>.github.io/opencite-verifier`).
2. Update `http://127.0.0.1:8080` in `research-hub/synthnet_research_hub.hocon` (`tools` and `link_labels`), `research-hub/agent-manifest.json` (`allowed_peers`), and `research-hub/js/research-demos.js` (`PEER_VERIFIER_ORIGIN` and `PEER_NETWORK_URL`) to point to Site A's HTTPS URL.
3. Re-run `build_network.mjs` on `research-hub` and deploy `research-hub/`. GitHub Pages natively serves `Access-Control-Allow-Origin: *` on static JSON artifacts and allows Action Bridge framing.
