#!/usr/bin/env node
// Zero-dependency deployment URL rewriter & official Agentic Web rebuilder for OpenCite & SynthNet.
//
// Usage:
//   node configure-deploy.mjs --site-a <URL_A> --site-b <URL_B> [--dry-run] [--skip-build]
//
// Example (Vercel / Cloudflare Pages):
//   node configure-deploy.mjs --site-a https://opencite.vercel.app --site-b https://synthnet.vercel.app
//
// Example (Restore local dual-site loopback ports):
//   node configure-deploy.mjs --site-a http://127.0.0.1:8080 --site-b http://localhost:8081

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const TARGET_FILES = [
  "research-hub/agent-manifest.json",
  "research-hub/synthnet_research_hub.hocon",
  "research-hub/js/research-demos.js",
  "research-hub/js/hub-app.js",
  "research-hub/index.html",
  "verifier-node/index.html",
  "verifier-node/js/verifier-app.js"
];

function printUsage() {
  console.log([
    "Usage:",
    "  node configure-deploy.mjs --site-a <URL_A> --site-b <URL_B> [--dry-run] [--skip-build] [--build-script <path>]",
    "",
    "Options:",
    "  --site-a <url>         Public (or local) base URL for Site A (OpenCite Verifier Node)",
    "  --site-b <url>         Public (or local) base URL for Site B (SynthNet Research Hub)",
    "  --dry-run              Preview planned replacements without writing files or rebuilding",
    "  --skip-build           Rewrite files without invoking official build_network.mjs",
    "  --build-script <path>  Override path to official build_network.mjs",
    "  -h, --help             Show this help message"
  ].join("\n"));
}

function parseArgs(argv) {
  const opts = {
    siteA: null,
    siteB: null,
    dryRun: false,
    skipBuild: false,
    buildScript: resolve(__dirname, "../agentic-web/skills/agentify-website/scripts/build_network.mjs")
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      printUsage();
      process.exit(0);
    } else if (arg === "--site-a") {
      opts.siteA = argv[++i];
    } else if (arg === "--site-b") {
      opts.siteB = argv[++i];
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--skip-build") {
      opts.skipBuild = true;
    } else if (arg === "--build-script") {
      opts.buildScript = resolve(argv[++i]);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!opts.siteA || !opts.siteB) {
    throw new Error("Both --site-a and --site-b are required.");
  }
  return opts;
}

function normalizeUrl(raw, label) {
  let parsed;
  try {
    parsed = new URL(String(raw).trim());
  } catch (_err) {
    throw new Error(`Invalid ${label} URL: "${raw}"`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} URL must use http:// or https://, got "${raw}"`);
  }
  const base = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  return {
    base,
    origin: parsed.origin,
    host: parsed.host,
    pathname: parsed.pathname.replace(/\/+$/, "")
  };
}

/**
 * Detect current configured Site A and Site B URLs so the script can be run repeatedly
 * in either direction (local -> production -> local).
 */
function detectCurrentEndpoints() {
  let currentA = "http://127.0.0.1:8080";
  let currentB = "http://localhost:8081";

  const demosPath = join(__dirname, "research-hub/js/research-demos.js");
  if (existsSync(demosPath)) {
    const content = readFileSync(demosPath, "utf8");
    const m = /PEER_VERIFIER_ORIGIN\s*=\s*"([^"]+)"/.exec(content);
    if (m) {
      currentA = m[1].replace(/\/+$/, "");
    }
  }

  const siteAIndexPath = join(__dirname, "verifier-node/index.html");
  if (existsSync(siteAIndexPath)) {
    const content = readFileSync(siteAIndexPath, "utf8");
    const m = /id="partner-hub-link"\s+href="([^"]+)"/.exec(content);
    if (m) {
      currentB = m[1].replace(/\/+$/, "");
    }
  }

  return {
    a: normalizeUrl(currentA, "current Site A"),
    b: normalizeUrl(currentB, "current Site B")
  };
}

function replaceAllSafe(text, from, to) {
  if (!from || from === to) {
    return { text, count: 0 };
  }
  const parts = text.split(from);
  return {
    text: parts.join(to),
    count: parts.length - 1
  };
}

function transformFile(relPath, content, prev, next) {
  let updated = content;
  let totalReplacements = 0;

  // Special handling for agent-manifest.json: allowed_peers must contain exact origin (no subpath)
  if (relPath === "research-hub/agent-manifest.json") {
    const manifest = JSON.parse(content);
    const oldPeers = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
    const nextPeers = oldPeers.map((peer) => (peer === prev.a.origin ? next.a.origin : peer));
    if (!nextPeers.includes(next.a.origin)) {
      nextPeers.push(next.a.origin);
    }
    manifest.allowed_peers = nextPeers;
    const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
    return {
      updated: serialized,
      replacements: serialized === content ? 0 : 1
    };
  }

  // Order matters: replace full base URLs first, then bare host labels (used in SVG topology nodes)
  const pairs = [
    [prev.a.base, next.a.base],
    [prev.b.base, next.b.base],
    [prev.a.origin, next.a.origin],
    [prev.b.origin, next.b.origin],
    [prev.a.host, next.a.host],
    [prev.b.host, next.b.host]
  ];

  // Deduplicate pairs while preserving order
  const seen = new Set();
  for (const [from, to] of pairs) {
    const key = `${from}=>${to}`;
    if (seen.has(key) || from === to) {
      continue;
    }
    seen.add(key);
    const res = replaceAllSafe(updated, from, to);
    updated = res.text;
    totalReplacements += res.count;
  }

  return { updated, replacements: totalReplacements };
}

function runOfficialBuild(buildScript, siteDir, hoconName, checkOnly) {
  const hoconPath = join(__dirname, siteDir, hoconName);
  const manifestPath = join(__dirname, siteDir, "agent-manifest.json");
  const args = [buildScript, hoconPath, "--manifest", manifestPath];
  if (checkOnly) {
    args.push("--check");
  }
  const mode = checkOnly ? "--check" : "build";
  console.log(`\n[official] ${mode} ${siteDir} ...`);
  execFileSync(process.execPath, args, { stdio: "inherit" });
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}\n`);
    printUsage();
    process.exit(2);
  }

  const prev = detectCurrentEndpoints();
  const next = {
    a: normalizeUrl(opts.siteA, "--site-a"),
    b: normalizeUrl(opts.siteB, "--site-b")
  };

  console.log("OpenCite & SynthNet Deployment Configurator");
  console.log(`  Site A (OpenCite): ${prev.a.base} -> ${next.a.base} (origin: ${next.a.origin}, host: ${next.a.host})`);
  console.log(`  Site B (SynthNet): ${prev.b.base} -> ${next.b.base} (origin: ${next.b.origin}, host: ${next.b.host})`);
  if (opts.dryRun) {
    console.log("  Mode: DRY RUN (no files will be modified)\n");
  } else {
    console.log("");
  }

  if (next.a.pathname) {
    console.log(
      `[note] Site A uses subpath "${next.a.pathname}". Verify that research-hub/synthnet_research_hub.hocon "How to work" references the path-derived partner tool name if build_network.mjs warns.`
    );
  }

  let modifiedFiles = 0;
  for (const relPath of TARGET_FILES) {
    const absPath = join(__dirname, relPath);
    if (!existsSync(absPath)) {
      throw new Error(`Expected project file missing: ${relPath}`);
    }
    const before = readFileSync(absPath, "utf8");
    const { updated, replacements } = transformFile(relPath, before, prev, next);
    const changed = updated !== before;
    if (changed) {
      modifiedFiles += 1;
      if (!opts.dryRun) {
        writeFileSync(absPath, updated, "utf8");
      }
      console.log(`  [${opts.dryRun ? "DRY" : "UPDATED"}] ${relPath} (${replacements} replacement(s))`);
    } else {
      console.log(`  [UNCHANGED] ${relPath}`);
    }
  }

  console.log(`\nSummary: ${modifiedFiles}/${TARGET_FILES.length} target file(s) ${opts.dryRun ? "would be updated" : "updated"}.`);

  if (opts.dryRun || opts.skipBuild) {
    return;
  }

  if (!existsSync(opts.buildScript)) {
    throw new Error(`Official build_network.mjs not found at: ${opts.buildScript}`);
  }

  runOfficialBuild(opts.buildScript, "verifier-node", "opencite_verifier.hocon", false);
  runOfficialBuild(opts.buildScript, "research-hub", "synthnet_research_hub.hocon", false);
  runOfficialBuild(opts.buildScript, "verifier-node", "opencite_verifier.hocon", true);
  runOfficialBuild(opts.buildScript, "research-hub", "synthnet_research_hub.hocon", true);

  console.log("\nALL DONE: Dual-site URLs reconfigured, network graphs rebuilt, and official --check passed with 0 errors.");
}

main();
