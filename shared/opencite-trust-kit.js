// OpenCite Trust Kit — Zero-dependency cryptographic provenance & Agentic Web peer inspector.
// Runs identically in modern browsers and Node.js >= 22 via native Web Crypto (crypto.subtle).
// License: Apache-2.0

const encoder = new TextEncoder();
let memoryKeyPairCache = null;

/**
 * Deterministic Canonical JSON serialization (RFC 8785 style key sorting).
 * Guarantees identical byte sequences across engines regardless of object property insertion order.
 */
export function canonicalizeJson(value) {
  if (value === null || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Canonical JSON does not permit NaN or Infinity.");
    }
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? "null" : canonicalizeJson(item)));
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    const pairs = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`);
    return `{${pairs.join(",")}}`;
  }
  return "null";
}

/**
 * Compute real FIPS 180-4 SHA-256 hex digest (64 lowercase hex characters) using Web Crypto.
 */
export async function sha256Hex(input) {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i += 1) {
    hex += view[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Compute prefixed sha256:<64-hex> digest over the canonical JSON representation of a value.
 */
export async function computeCanonicalHash(value) {
  const canonical = canonicalizeJson(value);
  const hex = await sha256Hex(canonical);
  return `sha256:${hex}`;
}

/**
 * Encode Uint8Array to URL-safe Base64 (RFC 4648 §5) without padding.
 */
export function bytesToBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  const b64 = typeof btoa === "function"
    ? btoa(binary)
    : Buffer.from(arr).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Decode URL-safe Base64 string back into Uint8Array.
 */
export function base64UrlToBytes(b64url) {
  const normalized = String(b64url || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  if (typeof atob === "function") {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, "base64"));
}

/**
 * Compute deterministic SHA-256 fingerprint of an ECDSA P-256 public JWK (RFC 7638 thumbprint fields).
 */
export async function computePublicKeyFingerprint(publicJwk) {
  if (!publicJwk || publicJwk.kty !== "EC" || publicJwk.crv !== "P-256" || !publicJwk.x || !publicJwk.y) {
    throw new Error("Invalid ECDSA P-256 public JWK.");
  }
  return computeCanonicalHash({
    crv: publicJwk.crv,
    kty: publicJwk.kty,
    x: publicJwk.x,
    y: publicJwk.y
  });
}

export function keyIdFromFingerprint(fingerprint) {
  const clean = String(fingerprint || "").replace(/^sha256:/, "");
  return `oc-p256-${clean.slice(0, 16)}`;
}

export function resetMemoryIssuerKeyPair() {
  memoryKeyPairCache = null;
}

/**
 * Generate or load an origin-scoped ECDSA P-256 signing keypair.
 * In browsers, persists JWK in origin localStorage so the host page and hidden Action Bridge iframe
 * share the exact same cryptographic identity. In Node tests, caches in memory.
 */
export async function getOrCreateIssuerKeyPair(options = {}) {
  const storageKey = options.storageKey || "opencite_issuer_ecdsa_p256_v1";
  const storage = options.storage !== undefined
    ? options.storage
    : (typeof localStorage !== "undefined" ? localStorage : null);

  if (storage) {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.privateJwk && parsed.publicJwk) {
          const privateKey = await globalThis.crypto.subtle.importKey(
            "jwk",
            parsed.privateJwk,
            { name: "ECDSA", namedCurve: "P-256" },
            true,
            ["sign"]
          );
          const publicKey = await globalThis.crypto.subtle.importKey(
            "jwk",
            parsed.publicJwk,
            { name: "ECDSA", namedCurve: "P-256" },
            true,
            ["verify"]
          );
          const publicKeyFingerprint = await computePublicKeyFingerprint(parsed.publicJwk);
          const keyId = keyIdFromFingerprint(publicKeyFingerprint);
          return {
            privateKey,
            publicKey,
            publicJwk: sanitizePublicJwk(parsed.publicJwk),
            publicKeyFingerprint,
            keyId,
            createdAt: parsed.createdAt || new Date().toISOString()
          };
        }
      }
    } catch (_err) {
      // Regenerate cleanly if stored JWK was malformed.
    }
  } else if (memoryKeyPairCache) {
    return memoryKeyPairCache;
  }

  const generated = await globalThis.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const privateJwk = await globalThis.crypto.subtle.exportKey("jwk", generated.privateKey);
  const rawPublicJwk = await globalThis.crypto.subtle.exportKey("jwk", generated.publicKey);
  const publicJwk = sanitizePublicJwk(rawPublicJwk);
  const publicKeyFingerprint = await computePublicKeyFingerprint(publicJwk);
  const keyId = keyIdFromFingerprint(publicKeyFingerprint);
  const createdAt = new Date().toISOString();

  const bundle = {
    privateKey: generated.privateKey,
    publicKey: generated.publicKey,
    publicJwk,
    publicKeyFingerprint,
    keyId,
    createdAt
  };

  if (storage) {
    try {
      storage.setItem(storageKey, JSON.stringify({
        privateJwk,
        publicJwk,
        keyId,
        publicKeyFingerprint,
        createdAt
      }));
    } catch (_err) {
      // Storage quota or private-mode fallback: keep using generated key in memory.
    }
  } else {
    memoryKeyPairCache = bundle;
  }

  return bundle;
}

function sanitizePublicJwk(jwk) {
  return {
    kty: "EC",
    crv: "P-256",
    x: jwk.x,
    y: jwk.y,
    ext: true,
    key_ops: ["verify"]
  };
}

/**
 * Export public-only JWK identity safe for cross-origin verification via Action Bridge.
 */
export async function exportIssuerPublicIdentity(options = {}) {
  const kp = options.keyPair || (await getOrCreateIssuerKeyPair(options));
  return {
    ok: true,
    protocol: "opencite-trust/v1",
    issuer: options.issuer || "OpenCite Verifier Node",
    algorithm: "ECDSA-P256-SHA256",
    curve: "P-256",
    keyId: kp.keyId,
    publicKeyFingerprint: kp.publicKeyFingerprint,
    publicJwk: sanitizePublicJwk(kp.publicJwk),
    createdAt: kp.createdAt
  };
}

/**
 * Extract the exact deterministic payload protected by contentHash and ECDSA P-256 signature.
 * Excludes contentHash and signature themselves so verifiers can recompute identically.
 */
export function extractSignableReceiptPayload(receipt) {
  if (!receipt || typeof receipt !== "object") {
    throw new Error("Receipt must be an object.");
  }
  return {
    receiptId: String(receipt.receiptId || ""),
    protocol: String(receipt.protocol || "opencite-provenance/v2"),
    issuer: String(receipt.issuer || "OpenCite Verifier Node"),
    claim: String(receipt.claim || ""),
    extractedDoi: receipt.extractedDoi ? String(receipt.extractedDoi) : null,
    domain: String(receipt.domain || "all"),
    verdict: String(receipt.verdict || "unverified"),
    confidenceScore: Number(receipt.confidenceScore ?? 0),
    isRetracted: Boolean(receipt.isRetracted),
    verificationSource: String(receipt.verificationSource || "local-fallback"),
    timestamp: String(receipt.timestamp || ""),
    evidenceCount: Number(receipt.evidenceCount ?? (Array.isArray(receipt.evidence) ? receipt.evidence.length : 0)),
    evidence: Array.isArray(receipt.evidence) ? receipt.evidence : [],
    summary: String(receipt.summary || "")
  };
}

/**
 * Sign a Provenance Receipt with real FIPS 180-4 SHA-256 + Web Crypto ECDSA P-256.
 */
export async function signProvenanceReceipt(unsignedReceipt, options = {}) {
  const kp = options.keyPair || (await getOrCreateIssuerKeyPair(options));
  const basePayload = { ...unsignedReceipt };
  if (!basePayload.receiptId) {
    const seedHash = await computeCanonicalHash({
      claim: basePayload.claim || "",
      extractedDoi: basePayload.extractedDoi || null,
      verdict: basePayload.verdict || "unverified",
      timestamp: basePayload.timestamp || ""
    });
    basePayload.receiptId = `OC-RCPT-${seedHash.slice(7, 15).toUpperCase()}`;
  }

  const signable = extractSignableReceiptPayload(basePayload);
  const canonical = canonicalizeJson(signable);
  const contentHash = `sha256:${await sha256Hex(canonical)}`;
  const rawSig = await globalThis.crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    kp.privateKey,
    encoder.encode(canonical)
  );

  return {
    ...signable,
    contentHash,
    signature: {
      algorithm: "ECDSA-P256-SHA256",
      curve: "P-256",
      keyId: kp.keyId,
      publicKeyFingerprint: kp.publicKeyFingerprint,
      value: bytesToBase64Url(new Uint8Array(rawSig)),
      signedFields: Object.keys(signable).sort()
    }
  };
}

/**
 * Independently verify a Provenance Receipt against an issuer's ECDSA P-256 public JWK.
 * Detects any single-character mutation in verdict, confidenceScore, claim, DOI, or evidence.
 */
export async function verifyProvenanceReceipt(receipt, publicJwk) {
  try {
    if (!receipt || typeof receipt !== "object") {
      return { valid: false, hashMatches: false, signatureValid: false, reason: "Missing receipt object." };
    }
    if (!publicJwk || publicJwk.kty !== "EC" || publicJwk.crv !== "P-256" || publicJwk.d) {
      return { valid: false, hashMatches: false, signatureValid: false, reason: "Invalid or non-public ECDSA P-256 JWK." };
    }
    if (!receipt.signature || typeof receipt.signature.value !== "string" || !receipt.contentHash) {
      return { valid: false, hashMatches: false, signatureValid: false, reason: "Receipt lacks contentHash or ECDSA signature." };
    }

    const signable = extractSignableReceiptPayload(receipt);
    const canonical = canonicalizeJson(signable);
    const recomputedHash = `sha256:${await sha256Hex(canonical)}`;
    const hashMatches = recomputedHash === receipt.contentHash;

    const publicKeyFingerprint = await computePublicKeyFingerprint(publicJwk);
    const expectedKeyId = keyIdFromFingerprint(publicKeyFingerprint);

    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "jwk",
      sanitizePublicJwk(publicJwk),
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["verify"]
    );

    const sigBytes = base64UrlToBytes(receipt.signature.value);
    const signatureValid = await globalThis.crypto.subtle.verify(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      cryptoKey,
      sigBytes,
      encoder.encode(canonical)
    );

    const valid = Boolean(hashMatches && signatureValid);
    let reason = "ECDSA P-256 signature and FIPS 180-4 SHA-256 canonical digest verified.";
    if (!hashMatches && !signatureValid) {
      reason = "Payload tampered: recomputed SHA-256 digest and ECDSA P-256 signature both mismatch.";
    } else if (!hashMatches) {
      reason = "Digest mismatch: contentHash does not match canonical payload.";
    } else if (!signatureValid) {
      reason = "Cryptographic signature rejected by issuer public key.";
    }

    return {
      valid,
      hashMatches,
      signatureValid,
      algorithm: "ECDSA-P256-SHA256",
      keyId: receipt.signature.keyId || null,
      expectedKeyId,
      publicKeyFingerprint,
      expectedHash: receipt.contentHash,
      recomputedHash,
      reason
    };
  } catch (error) {
    return {
      valid: false,
      hashMatches: false,
      signatureValid: false,
      reason: `Verification error: ${error.message}`
    };
  }
}

/**
 * Live Agentic Peer Inspector — reusable diagnostic suite for any Worldwide Agentic Web site.
 * Validates manifest schema, CORS headers, network graph, discovery files, Action Bridge handshake,
 * and optional ECDSA P-256 cryptographic provenance identity.
 */
export async function inspectAgenticPeer(targetInput, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const startedAt = Date.now();
  const checks = [];

  const record = (id, label, status, detail, data = null) => {
    checks.push({ id, label, status, detail, ...(data ? { data } : {}) });
  };

  let parsedUrl;
  try {
    parsedUrl = new URL(String(targetInput || "").trim());
  } catch (_err) {
    record("url_parse", "Target URL syntax", "FAIL", `Invalid HTTP/HTTPS URL: "${targetInput}"`);
    return finalizeReport(targetInput, null, null, startedAt, checks);
  }

  // Resolve URL per Worldwide Agentic Web MVP Spec §3.2:
  // - If pathname ends with "/" (or is empty "/"), the URL names a site root folder.
  // - Otherwise, the final path segment names the published network and the parent path is the site base
  //   (falling back to treating the path as a folder only if parent manifest lookup fails).
  const cleanHref = parsedUrl.href.replace(/[?#].*$/, "");
  const pathname = parsedUrl.pathname || "/";
  let siteBase;
  let requestedNetwork = null;

  if (pathname === "/" || pathname.endsWith("/")) {
    siteBase = cleanHref.replace(/\/$/, "");
  } else {
    const segs = pathname.split("/");
    requestedNetwork = decodeURIComponent(segs.pop() || "") || null;
    siteBase = `${parsedUrl.origin}${segs.join("/")}`;
  }

  let manifest = null;
  let manifestRes = null;
  let manifestUrl = `${siteBase}/agent-manifest.json`;

  try {
    manifestRes = await fetchImpl(manifestUrl, { mode: "cors" });
    if ((!manifestRes || manifestRes.status === 404) && requestedNetwork) {
      // Fallback: caller may have omitted trailing slash on a subfolder site root
      const folderBase = cleanHref.replace(/\/$/, "");
      const folderManifestUrl = `${folderBase}/agent-manifest.json`;
      const retryRes = await fetchImpl(folderManifestUrl, { mode: "cors" });
      if (retryRes && retryRes.status === 200) {
        siteBase = folderBase;
        requestedNetwork = null;
        manifestUrl = folderManifestUrl;
        manifestRes = retryRes;
      }
    }
  } catch (err) {
    record("manifest_discovery", "agent-manifest.json fetch & schema", "FAIL", `Network or CORS block fetching ${manifestUrl}: ${err.message}`);
    return finalizeReport(targetInput, siteBase, requestedNetwork, startedAt, checks);
  }

  if (!manifestRes || manifestRes.status !== 200) {
    record("manifest_discovery", "agent-manifest.json fetch & schema", "FAIL", `${manifestUrl} returned HTTP ${manifestRes ? manifestRes.status : "ERR"}`);
    return finalizeReport(targetInput, siteBase, requestedNetwork, startedAt, checks);
  }

  try {
    manifest = JSON.parse(await manifestRes.text());
  } catch (err) {
    record("manifest_discovery", "agent-manifest.json fetch & schema", "FAIL", `Invalid JSON in manifest: ${err.message}`);
    return finalizeReport(targetInput, siteBase, requestedNetwork, startedAt, checks);
  }

  const netEntry = requestedNetwork
    ? (manifest.networks || []).find((n) => n.name === requestedNetwork)
    : (manifest.networks || [])[0];

  if (!netEntry || !netEntry.name || !netEntry.front_man || !netEntry.hocon) {
    record("manifest_discovery", "agent-manifest.json fetch & schema", "FAIL", requestedNetwork
      ? `Manifest lists no network matching "${requestedNetwork}".`
      : "Manifest missing required networks[0] fields (name, front_man, hocon).");
    return finalizeReport(targetInput, siteBase, requestedNetwork, startedAt, checks);
  }

  record("manifest_discovery", "agent-manifest.json fetch & schema", "PASS", `Resolved network "${netEntry.name}" (front_man: ${netEntry.front_man}, peer_policy: ${manifest.peer_policy?.mode || "unspecified"}).`, {
    brand: manifest.brand || null,
    network: netEntry.name,
    frontMan: netEntry.front_man,
    peerPolicy: manifest.peer_policy?.mode || null
  });

  // 2. CORS header check (in browsers, Access-Control-Allow-Origin is not a CORS-safelisted response header,
  // so a successful mode:"cors" cross-origin response body read itself proves browser CORS enforcement passed).
  const acao = manifestRes.headers?.get?.("access-control-allow-origin");
  const targetOrigin = new URL(siteBase).origin;
  const browserOrigin = typeof window !== "undefined" && window.location ? window.location.origin : null;
  if (acao === "*" || acao) {
    record("cors_compliance", "Cross-Origin Resource Sharing (CORS)", "PASS", `Access-Control-Allow-Origin: ${acao}`);
  } else if (browserOrigin && browserOrigin !== targetOrigin) {
    record("cors_compliance", "Cross-Origin Resource Sharing (CORS)", "PASS", `Browser cross-origin CORS read verified (${browserOrigin} -> ${targetOrigin}).`);
  } else if (browserOrigin && browserOrigin === targetOrigin) {
    record("cors_compliance", "Cross-Origin Resource Sharing (CORS)", "PASS", `Same-origin read verified (${targetOrigin}); public artifacts ready.`);
  } else {
    record("cors_compliance", "Cross-Origin Resource Sharing (CORS)", "WARN", "Fetch succeeded, but Access-Control-Allow-Origin header was not exposed.");
  }

  // 3. Network graph check
  const hoconUrl = new URL(netEntry.hocon, `${siteBase}/`).href;
  try {
    const netRes = await fetchImpl(hoconUrl, { mode: "cors" });
    if (netRes.status !== 200) {
      record("network_definition", "Portable network graph (.network.json)", "FAIL", `${hoconUrl} returned HTTP ${netRes.status}`);
    } else {
      const netJson = JSON.parse(await netRes.text());
      const tools = Array.isArray(netJson.tools) ? netJson.tools : [];
      const frontSpec = tools.find((t) => t.name === netEntry.front_man);
      if (!frontSpec || typeof frontSpec.instructions !== "string") {
        record("network_definition", "Portable network graph (.network.json)", "FAIL", `Front agent "${netEntry.front_man}" missing or has no instructions.`);
      } else {
        record("network_definition", "Portable network graph (.network.json)", "PASS", `Validated ${tools.length} agent/tool node(s); default model hint: ${netJson.llm_config?.model_name || "caller-defined"}.`, {
          hoconUrl,
          nodeCount: tools.length,
          exposedTools: frontSpec.tools || []
        });
      }
    }
  } catch (err) {
    record("network_definition", "Portable network graph (.network.json)", "FAIL", `Failed reading ${hoconUrl}: ${err.message}`);
  }

  // 4. Discovery metadata (.well-known/nsdeploy.json & links.json)
  try {
    const wkUrl = `${siteBase}/.well-known/nsdeploy.json`;
    const linksUrl = `${siteBase}/links.json`;
    const [wkRes, linksRes] = await Promise.all([
      fetchImpl(wkUrl, { mode: "cors" }).catch(() => null),
      fetchImpl(linksUrl, { mode: "cors" }).catch(() => null)
    ]);
    const wkOk = wkRes && wkRes.status === 200;
    const linksOk = linksRes && linksRes.status === 200;
    record(
      "discovery_metadata",
      "Discovery metadata (links.json & .well-known)",
      linksOk ? "PASS" : "WARN",
      `links.json: ${linksOk ? "200 OK" : "missing"}, .well-known/nsdeploy.json: ${wkOk ? "200 OK" : "optional/missing"}`
    );
  } catch (_err) {
    record("discovery_metadata", "Discovery metadata (links.json & .well-known)", "WARN", "Optional discovery files unavailable.");
  }

  // 5. Action Bridge & 6. Cryptographic Identity
  if (manifest.actions && manifest.actions.bridge) {
    const bridgeUrl = new URL(manifest.actions.bridge, `${siteBase}/`).href;
    if (typeof options.probeBridge === "function") {
      try {
        const probe = await options.probeBridge(bridgeUrl, manifest.brand || netEntry.name, manifest);
        record(
          "action_bridge",
          "Action Bridge iframe handshake",
          "PASS",
          `Connected via nsdeploy-actions-v1; ${probe.catalog.length} shared action(s): ${probe.catalog.map((a) => a.name).join(", ") || "none"}.`,
          { bridgeUrl, sharedActions: probe.catalog.map((a) => ({ name: a.name, effect: a.effect })) }
        );
        if (probe.publicIdentity && probe.publicIdentity.publicJwk) {
          const fp = await computePublicKeyFingerprint(probe.publicIdentity.publicJwk);
          record(
            "cryptographic_identity",
            "ECDSA P-256 Provenance Identity",
            "PASS",
            `Verified P-256 public key (${probe.publicIdentity.keyId || keyIdFromFingerprint(fp)}); fingerprint ${fp.slice(0, 27)}...`,
            {
              keyId: probe.publicIdentity.keyId || keyIdFromFingerprint(fp),
              publicKeyFingerprint: fp,
              algorithm: probe.publicIdentity.algorithm || "ECDSA-P256-SHA256"
            }
          );
        } else {
          record("cryptographic_identity", "ECDSA P-256 Provenance Identity", "WARN", "Peer does not expose get_issuer_public_key (standard Agentic Web site without OpenCite Trust Kit).");
        }
      } catch (err) {
        record("action_bridge", "Action Bridge iframe handshake", "FAIL", `Bridge handshake failed at ${bridgeUrl}: ${err.message}`);
      }
    } else {
      // Non-browser / Node check: verify bridge HTML is reachable
      try {
        const bRes = await fetchImpl(bridgeUrl);
        record(
          "action_bridge",
          "Action Bridge endpoint",
          bRes.status === 200 ? "PASS" : "FAIL",
          `${bridgeUrl} answered HTTP ${bRes.status}`
        );
      } catch (err) {
        record("action_bridge", "Action Bridge endpoint", "FAIL", `Could not fetch ${bridgeUrl}: ${err.message}`);
      }
    }
  } else {
    record("action_bridge", "Action Bridge configuration", "WARN", "Manifest declares no actions.bridge (read-only instruction-only peer).");
  }

  return finalizeReport(targetInput, siteBase, netEntry.name, startedAt, checks);
}

function finalizeReport(targetInput, siteBase, networkName, startedAt, checks) {
  const hasFail = checks.some((c) => c.status === "FAIL");
  const hasWarn = checks.some((c) => c.status === "WARN");
  const passedCount = checks.filter((c) => c.status === "PASS").length;
  return {
    protocol: "opencite-peer-audit/v1",
    targetInput: String(targetInput || ""),
    siteBase,
    networkName,
    inspectedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    overallStatus: hasFail ? "FAIL" : (hasWarn ? "PASS_WITH_WARNINGS" : "PASS"),
    passedCount,
    totalCount: checks.length,
    checks
  };
}
