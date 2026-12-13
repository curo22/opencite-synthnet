// Built-in adversarial & open-science research presets for SynthNet Research Hub.
// Designed so judges can evaluate live hallucinated-DOI detection, retraction catching,
// and Web Crypto ECDSA P-256 signature verification in 10 seconds without an API key.

export const PEER_VERIFIER_ORIGIN = "https://opencite-verifier.vercel.app";
export const PEER_NETWORK_URL = "https://opencite-verifier.vercel.app/opencite_verifier";

export const PROVIDER_PRESETS = [
  {
    id: "otari",
    label: "Mozilla Otari (Default Recommended)",
    baseUrl: "https://api.otari.ai/api/v1",
    model: "alibaba/qwen3.8-flash"
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini"
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini"
  },
  {
    id: "custom",
    label: "Custom OpenAI-Compatible Endpoint",
    baseUrl: "",
    model: ""
  }
];

export const RESEARCH_PRESETS = [
  {
    id: "preset-hallucination-audit",
    title: "AI Literature Review Audit: Catching Hallucinated DOIs & Retracted Papers",
    domain: "biomedical-audit",
    question: "Audit an AI-generated clinical and NLP literature review citing three works: (1) Gao et al. 2023 on LLM citation verification (doi:10.18653/v1/2023.emnlp-main.398), (2) a claimed Nature 2025 study on autonomous clinical agent consensus (doi:10.1038/s41586-025-99999-x), and (3) Mehra et al. 2020 multinational COVID-19 hydroxychloroquine registry analysis in The Lancet (doi:10.1016/S0140-6736(20)31180-6).",
    claims: [
      "Enabling Large Language Models to Generate Text with Citations shows post-hoc verification raises citation precision (doi:10.18653/v1/2023.emnlp-main.398).",
      "Autonomous clinical agent consensus achieves 99.4% diagnostic accuracy in Nature 2025 (doi:10.1038/s41586-025-99999-x).",
      "Multinational registry analysis demonstrates hydroxychloroquine clinical outcome trends in COVID-19 patients in The Lancet (doi:10.1016/S0140-6736(20)31180-6)."
    ],
    synthesisSections: [
      {
        heading: "1. Verified Evidence Retained in Synthesis",
        body: "Cross-origin audit via OpenCite confirmed that Gao et al. (EMNLP 2023) is an authentic, non-retracted peer-reviewed publication establishing that single-pass LLMs frequently emit unsupported inline citations unless paired with dedicated source verification [1]."
      },
      {
        heading: "2. Quarantined Citations: Fabricated DOI & Retracted Study Blocked",
        body: "Two high-risk citations in the draft were automatically quarantined before synthesis: citation [2] references DOI 10.1038/s41586-025-99999-x, which returned HTTP 404 Not Found across both Crossref and OpenAlex registries (hallucinated citation); citation [3] references DOI 10.1016/S0140-6736(20)31180-6, which exists in The Lancet but carries an official RETRACTED flag following the Surgisphere data audit."
      },
      {
        heading: "3. Cryptographic Provenance Guarantee",
        body: "Every verdict above is bound to a FIPS 180-4 SHA-256 canonical digest signed by OpenCite's ECDSA P-256 private key [1][2][3] and independently verified inside SynthNet's browser runtime. Click 'Simulate MITM Tamper' on any receipt below to test cryptographic rejection if an intermediary attempts to flip a retracted verdict to verified."
      }
    ]
  },
  {
    id: "preset-agentic-web",
    title: "Browser-Native Agentic Web: Zero-Trust CORS & BYOK Credential Isolation",
    domain: "agentic-web",
    question: "How does the Worldwide Agentic Web MVP architecture prevent a peer agent website from harvesting a visitor's BYOK LLM API key or private session context (sly_data) during cross-origin agent composition?",
    claims: [
      "Under the Worldwide Agentic Web MVP spec, BYOK API keys stay in the caller's browser and are never forwarded to peer agent sites.",
      "Cross-origin public agent artifacts require Access-Control-Allow-Origin headers and interactive user consent before third-party contact.",
      "Private context (sly_data) is deny-by-default across agent-site boundaries and requires explicit allow rules."
    ],
    synthesisSections: [
      {
        heading: "1. Decentralized Manifest Discovery & Same-Origin Isolation",
        body: "Under Worldwide Agentic Web MVP Profile 0.3, an agent site publishes a static agent-manifest.json and a declarative HOCON/JSON network graph without requiring a central registry [1]. Browsers enforce Same-Origin Policy boundaries, permitting cross-site artifact reads only when Access-Control-Allow-Origin headers are explicitly served [2]."
      },
      {
        heading: "2. BYOK Router Isolation & Explicit Consent Gate",
        body: "Visitor-supplied inference credentials remain scoped to local browser storage on the caller origin and are transmitted exclusively to the chosen OpenAI-compatible router (such as Mozilla Otari /api/v1), never to peer origins or Action Bridge frames [1][2]. Every cross-origin hop is gated by an interactive consent card."
      },
      {
        heading: "3. Deny-by-Default Private Context (sly_data)",
        body: "Cross-site delegation forwards only plain request text while stripping conversation history and private sly_data fields unless named in destination-scoped allow rules [3]."
      }
    ]
  },
  {
    id: "preset-open-science",
    title: "Open Science Reproducibility Crisis & Retraction Hygiene Audit",
    domain: "open-science",
    question: "Evaluate empirical evidence on the scientific replication crisis alongside FAIR machine-actionable metadata principles, while auditing historical retracted literature traps (doi:10.1126/science.aac4716, doi:10.1038/sdata.2016.18, doi:10.1016/S0140-6736(97)11096-0).",
    claims: [
      "Estimating the Reproducibility of Psychological Science replicated 100 studies in Science (doi:10.1126/science.aac4716).",
      "The FAIR Guiding Principles for Scientific Data Management and Stewardship establish machine-actionable provenance (doi:10.1038/sdata.2016.18).",
      "Audit legacy Wakefield 1998 Lancet citation for retraction status prior to inclusion (doi:10.1016/S0140-6736(97)11096-0)."
    ],
    synthesisSections: [
      {
        heading: "1. Empirical Replication Baselines Verified Live",
        body: "Live registry verification confirms the Open Science Collaboration study in Science (2015), where only 36% of 100 replications achieved statistical significance compared with 97% of original publications [1]."
      },
      {
        heading: "2. FAIR Machine-Actionable Stewardship & Retraction Blocking",
        body: "Wilkinson et al. (Scientific Data, 2016) formalize Findable, Accessible, Interoperable, and Reusable metadata for autonomous computational agents [2]. Simultaneously, OpenCite flagged and excluded the 1998 Wakefield Lancet paper due to its formal retraction record [3]."
      }
    ]
  }
];

export const INITIAL_ARCHIVED_BRIEFS = [
  {
    briefId: "SN-BRF-001",
    title: "Worldwide Agentic Web Zero-Trust Cross-Origin Baseline Brief",
    domain: "agentic-web",
    receiptIds: ["OC-RCPT-A19F4C02"],
    publishedAt: "2026-12-13T10:30:00.000Z",
    mode: "Instant Demo"
  }
];
