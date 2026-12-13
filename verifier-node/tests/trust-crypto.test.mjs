// Cryptographic Provenance & Live Citation Verification Unit Tests (10 cases).
// Covers FIPS 180-4 SHA-256 vectors, Canonical JSON key-order invariance, Web Crypto ECDSA P-256
// signing/verification/tamper rejection, balanced-parenthesis DOI extraction, fabricated 404 DOIs,
// retracted papers, CORS-safe simple GET enforcement, and offline fallback.

import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalizeJson,
  computeCanonicalHash,
  exportIssuerPublicIdentity,
  getOrCreateIssuerKeyPair,
  resetMemoryIssuerKeyPair,
  sha256Hex,
  signProvenanceReceipt,
  verifyProvenanceReceipt
} from "../js/trust-kit.js";
import {
  extractDoiFromText,
  lookupCitationInCorpus,
  verifyClaimAgainstCorpus
} from "../js/citation-corpus.js";

test("T1: sha256Hex matches official NIST FIPS 180-4 test vectors (64 lowercase hex chars)", async () => {
  const emptyDigest = await sha256Hex("");
  assert.equal(emptyDigest, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(emptyDigest.length, 64);

  const abcDigest = await sha256Hex("abc");
  assert.equal(abcDigest, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("T2: canonicalizeJson and computeCanonicalHash are invariant to object key insertion order", async () => {
  const objA = {
    verdict: "verified",
    confidenceScore: 95,
    nested: { z: [1, { b: true, a: null }], a: "first" },
    claim: "Deterministic serialization"
  };
  const objB = {
    claim: "Deterministic serialization",
    nested: { a: "first", z: [1, { a: null, b: true }] },
    confidenceScore: 95,
    verdict: "verified",
    ignoredUndefined: undefined
  };

  assert.equal(canonicalizeJson(objA), canonicalizeJson(objB));
  const hashA = await computeCanonicalHash(objA);
  const hashB = await computeCanonicalHash(objB);
  assert.equal(hashA, hashB);
  assert.match(hashA, /^sha256:[0-9a-f]{64}$/);
});

test("T3: ECDSA P-256 keypair persists across simulated origin localStorage and strips private d on export", async () => {
  resetMemoryIssuerKeyPair();
  const backing = new Map();
  const fakeStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, v)
  };

  const firstLoad = await getOrCreateIssuerKeyPair({ storage: fakeStorage, storageKey: "test_p256" });
  const bridgeIframeLoad = await getOrCreateIssuerKeyPair({ storage: fakeStorage, storageKey: "test_p256" });

  assert.equal(firstLoad.keyId, bridgeIframeLoad.keyId);
  assert.equal(firstLoad.publicKeyFingerprint, bridgeIframeLoad.publicKeyFingerprint);

  const pubIdentity = await exportIssuerPublicIdentity({ keyPair: firstLoad });
  assert.equal(pubIdentity.algorithm, "ECDSA-P256-SHA256");
  assert.equal(pubIdentity.publicJwk.kty, "EC");
  assert.equal(pubIdentity.publicJwk.crv, "P-256");
  assert.equal(pubIdentity.publicJwk.d, undefined, "Public JWK must never leak private scalar d");
});

test("T4: signProvenanceReceipt produces verifiable Web Crypto ECDSA P-256 signature", async () => {
  resetMemoryIssuerKeyPair();
  const signed = await signProvenanceReceipt({
    claim: "FAIR metadata enables machine-actionable provenance (doi:10.1038/sdata.2016.18).",
    extractedDoi: "10.1038/sdata.2016.18",
    domain: "open-science",
    verdict: "verified",
    confidenceScore: 96,
    isRetracted: false,
    verificationSource: "live-openalex-crossref",
    timestamp: "2026-12-13T12:00:00.000Z",
    evidence: []
  });

  assert.match(signed.contentHash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(signed.signature.algorithm, "ECDSA-P256-SHA256");
  assert.ok(signed.signature.value.length > 40);

  const { publicJwk } = await exportIssuerPublicIdentity();
  const verification = await verifyProvenanceReceipt(signed, publicJwk);
  assert.equal(verification.valid, true);
  assert.equal(verification.hashMatches, true);
  assert.equal(verification.signatureValid, true);
});

test("T5: verifyProvenanceReceipt rejects any 1-character payload tamper or wrong public key", async () => {
  resetMemoryIssuerKeyPair();
  const signed = await signProvenanceReceipt({
    claim: "Retracted hydroxychloroquine study (doi:10.1016/S0140-6736(20)31180-6)",
    extractedDoi: "10.1016/S0140-6736(20)31180-6",
    domain: "biomedical-audit",
    verdict: "retracted",
    confidenceScore: 0,
    isRetracted: true,
    verificationSource: "live-openalex-crossref",
    timestamp: "2026-12-13T12:05:00.000Z",
    evidence: []
  });
  const { publicJwk } = await exportIssuerPublicIdentity();

  // Attack 1: Flip verdict from retracted to verified
  const verdictTampered = structuredClone(signed);
  verdictTampered.verdict = "verified";
  const check1 = await verifyProvenanceReceipt(verdictTampered, publicJwk);
  assert.equal(check1.valid, false);
  assert.equal(check1.hashMatches, false);
  assert.equal(check1.signatureValid, false);

  // Attack 2: Increment confidenceScore by 1
  const scoreTampered = structuredClone(signed);
  scoreTampered.confidenceScore = 1;
  const check2 = await verifyProvenanceReceipt(scoreTampered, publicJwk);
  assert.equal(check2.valid, false);

  // Attack 3: Mutate 1 character in claim AND recompute contentHash without private key
  const hashRecomputedAttack = structuredClone(signed);
  hashRecomputedAttack.claim = `${signed.claim}!`;
  const check3 = await verifyProvenanceReceipt(hashRecomputedAttack, publicJwk);
  assert.equal(check3.valid, false);
  assert.equal(check3.signatureValid, false);

  // Attack 4: Verify against a different attacker-generated P-256 public key
  const attackerKey = await globalThis.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const attackerJwk = await globalThis.crypto.subtle.exportKey("jwk", attackerKey.publicKey);
  delete attackerJwk.d;
  const check4 = await verifyProvenanceReceipt(signed, attackerJwk);
  assert.equal(check4.valid, false);
  assert.equal(check4.signatureValid, false);
});

test("T6: extractDoiFromText preserves balanced parentheses in Lancet PII DOIs while stripping outer punctuation", () => {
  assert.equal(
    extractDoiFromText("Audit Lancet registry paper (doi:10.1016/S0140-6736(20)31180-6)."),
    "10.1016/S0140-6736(20)31180-6"
  );
  assert.equal(
    extractDoiFromText("Legacy Wakefield citation [10.1016/S0140-6736(97)11096-0], cited in draft."),
    "10.1016/S0140-6736(97)11096-0"
  );
  assert.equal(
    extractDoiFromText("Fake Nature paper 10.1038/s41586-025-99999-x; please check."),
    "10.1038/s41586-025-99999-x"
  );
});

test("T7: verifyClaimAgainstCorpus detects fabricated 404 DOI and sends zero custom CORS-preflight headers", async () => {
  const seenCalls = [];
  const mockFetch = async (url, init = {}) => {
    seenCalls.push({ url, headers: init.headers });
    return new Response("Not Found", { status: 404 });
  };

  const res = await verifyClaimAgainstCorpus(
    "Verify LLM-hallucinated Nature paper on quantum agents (doi:10.1038/s41586-025-99999-x).",
    "llm-reliability",
    { fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.equal(seenCalls.length, 2);
  for (const call of seenCalls) {
    assert.equal(call.headers, undefined, "Must send zero custom headers so browser skips CORS preflight");
  }
  assert.equal(res.receipt.verdict, "fabricated_doi");
  assert.equal(res.receipt.confidenceScore, 0);
  assert.equal(res.receipt.verificationSource, "live-openalex-crossref");
  assert.equal(res.receipt.extractedDoi, "10.1038/s41586-025-99999-x");

  const { publicJwk } = await exportIssuerPublicIdentity();
  assert.equal((await verifyProvenanceReceipt(res.receipt, publicJwk)).valid, true);
});

test("T8: verifyClaimAgainstCorpus flags formally retracted studies from OpenAlex/Crossref metadata", async () => {
  const mockFetch = async (url) => {
    if (url.includes("openalex.org")) {
      return new Response(JSON.stringify({
        id: "https://openalex.org/W3028547812",
        doi: "https://doi.org/10.1016/S0140-6736(20)31180-6",
        title: "RETRACTED: Hydroxychloroquine or chloroquine with or without a macrolide for treatment of COVID-19",
        publication_year: 2020,
        cited_by_count: 1038,
        is_retracted: true,
        open_access: { oa_url: "https://www.thelancet.com/article/S0140673620311806/pdf" },
        primary_location: { source: { display_name: "The Lancet" } },
        authorships: [{ author: { display_name: "Mandeep R. Mehra" } }]
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      message: {
        DOI: "10.1016/S0140-6736(20)31180-6",
        title: ["RETRACTED: Hydroxychloroquine or chloroquine with or without a macrolide for treatment of COVID-19"],
        "update-to": [{ type: "retraction", label: "Retraction" }]
      }
    }), { status: 200 });
  };

  const res = await verifyClaimAgainstCorpus(
    "Clinical registry study citing doi:10.1016/S0140-6736(20)31180-6.",
    "biomedical-audit",
    { fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.equal(res.receipt.verdict, "retracted");
  assert.equal(res.receipt.isRetracted, true);
  assert.equal(res.receipt.confidenceScore, 0);
  assert.equal(res.receipt.verificationSource, "live-openalex-crossref");
  assert.equal(res.receipt.evidence[0].citedByCount, 1038);
});

test("T9: verifyClaimAgainstCorpus verifies authentic live paper and downgrades mismatched metadata to partial_match", async () => {
  const mockFetch = async (url) => {
    if (url.includes("openalex.org")) {
      return new Response(JSON.stringify({
        id: "https://openalex.org/W4387928190",
        doi: "https://doi.org/10.18653/v1/2023.emnlp-main.398",
        title: "Enabling Large Language Models to Generate Text with Citations",
        publication_year: 2023,
        cited_by_count: 542,
        is_retracted: false,
        open_access: { oa_url: "https://aclanthology.org/2023.emnlp-main.398.pdf" },
        primary_location: { source: { display_name: "EMNLP 2023" } },
        authorships: [{ author: { display_name: "Tianyu Gao" } }, { author: { display_name: "Danqi Chen" } }]
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      message: {
        DOI: "10.18653/v1/2023.emnlp-main.398",
        title: ["Enabling Large Language Models to Generate Text with Citations"]
      }
    }), { status: 200 });
  };

  const matched = await verifyClaimAgainstCorpus(
    "Gao et al. (2023) evaluate LLM text generation with citations (doi:10.18653/v1/2023.emnlp-main.398).",
    "llm-reliability",
    { fetchImpl: mockFetch }
  );
  assert.equal(matched.receipt.verdict, "verified");
  assert.ok(matched.receipt.confidenceScore >= 85);
  assert.equal(matched.receipt.evidence[0].citedByCount, 542);

  // Wrong year (1999) + completely unrelated claim text -> downgraded to partial_match
  const mismatched = await verifyClaimAgainstCorpus(
    "Smith (1999) proved superconducting oceanic basalt magnetization dynamics (doi:10.18653/v1/2023.emnlp-main.398).",
    "all",
    { fetchImpl: mockFetch }
  );
  assert.equal(mismatched.receipt.verdict, "partial_match");
  assert.ok(mismatched.receipt.confidenceScore < 75);
});

test("T10: network outage falls back cleanly to local-fallback while still catching retracted local entries", async () => {
  const failingFetch = async () => {
    throw new Error("Simulated offline network");
  };

  const res = await verifyClaimAgainstCorpus(
    "Audit hydroxychloroquine study doi:10.1016/S0140-6736(20)31180-6 during offline mode.",
    "biomedical-audit",
    { fetchImpl: failingFetch }
  );
  assert.equal(res.ok, true);
  assert.equal(res.receipt.verificationSource, "local-fallback");
  assert.equal(res.receipt.verdict, "retracted");
  assert.equal(res.receipt.confidenceScore, 0);

  const lookup = await lookupCitationInCorpus("10.1016/S0140-6736(97)11096-0", { fetchImpl: failingFetch });
  assert.equal(lookup.ok, true);
  assert.equal(lookup.verificationSource, "local-fallback");
  assert.equal(lookup.citations[0].isRetracted, true);
});
