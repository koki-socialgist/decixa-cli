#!/usr/bin/env node
import { Decixa } from "decixa-sdk";
const CAPABILITIES = [
    "Search", "Extract", "Transform", "Analyze",
    "Generate", "Modify", "Communicate", "Transact", "Store",
];
const HELP = `
decixa — discover x402-enabled APIs from your terminal

Usage:
  decixa search <intent>              Search APIs by intent (vector search)
  decixa resolve <capability> [intent] Get the best API for a capability
  decixa detail <id>                   Get full details for an API
  decixa capabilities                  List all capabilities

Options:
  --limit <n>          Max results (default: 10)
  --budget <usdc>      Max USDC per call
  --latency <tier>     low | medium | high
  --sort <field>       trust | price_asc | price_desc
  --json               Output raw JSON

Examples:
  decixa search "extract social media posts"
  decixa resolve Extract "social media posts by keyword"
  decixa resolve Search --budget 0.05 --latency low
  decixa detail 550e8400-e29b-41d4-a716-446655440000
  decixa capabilities
`.trim();
// ── Arg parsing ──
function parseArgs(argv) {
    const args = [];
    const flags = {};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith("--")) {
            const key = argv[i].slice(2);
            if (key === "json" || key === "help") {
                flags[key] = "true";
            }
            else {
                flags[key] = argv[++i] ?? "";
            }
        }
        else {
            args.push(argv[i]);
        }
    }
    return { args, flags };
}
// ── Formatters ──
function formatPrice(pricing) {
    if (pricing.usdc_per_call !== null)
        return `$${pricing.usdc_per_call} USDC`;
    if (pricing.model === "unknown")
        return "—";
    return pricing.model;
}
function formatResolved(api, rank) {
    const lines = [
        `  ${rank}. ${api.name}`,
        `     Capability: ${api.capability ?? "—"}  |  Tags: ${api.tags.join(", ") || "—"}`,
        `     Price: ${formatPrice(api.pricing)}  |  Latency: ${api.latency_tier ?? "—"}  |  Agent Ready: ${api.agent_ready ? "Yes" : "No"}`,
        `     Endpoint: ${api.endpoint ?? "—"}`,
    ];
    return lines.join("\n");
}
function formatSummary(api, rank) {
    const trust = api.trust_score > 0 ? `Trust: ${api.trust_score}` : "Trust: —";
    const uptime = api.trust?.uptime_7d !== null ? `Uptime: ${api.trust.uptime_7d}%` : "";
    const lines = [
        `  ${rank}. ${api.name}`,
        `     ${api.description.slice(0, 100)}${api.description.length > 100 ? "…" : ""}`,
        `     Capability: ${api.capability ?? "—"}  |  Price: ${formatPrice(api.pricing)}  |  ${trust}${uptime ? `  |  ${uptime}` : ""}`,
        `     Endpoint: ${api.endpoint}`,
    ];
    return lines.join("\n");
}
// ── Commands ──
async function cmdSearch(decixa, intent, flags) {
    const result = await decixa.discover({
        task: intent,
        limit: Number(flags.limit) || 10,
        budget: flags.budget ? Number(flags.budget) : undefined,
        latency_tier: flags.latency,
        sort: flags.sort ?? "trust",
    });
    if (flags.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
    }
    console.log(`\n  Found ${result.total} APIs for "${intent}"\n`);
    if (result.apis.length === 0) {
        console.log("  No results.");
        return;
    }
    result.apis.forEach((api, i) => console.log(formatSummary(api, i + 1) + "\n"));
}
async function cmdResolve(decixa, capability, intent, flags) {
    const cap = CAPABILITIES.find(c => c.toLowerCase() === capability.toLowerCase());
    if (!cap) {
        console.error(`\n  Unknown capability: "${capability}"`);
        console.error(`  Valid: ${CAPABILITIES.join(", ")}\n`);
        process.exit(1);
    }
    const result = await decixa.resolve({
        capability: cap,
        intent,
        constraints: {
            budget: flags.budget ? Number(flags.budget) : undefined,
            latency: flags.latency,
        },
    });
    if (flags.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
    }
    if (result.is_fallback) {
        console.log(`\n  ⚠ Constraints relaxed: ${result.fallback_reason}`);
    }
    if (!result.recommended) {
        console.log("\n  No matching API found.\n");
        return;
    }
    console.log("\n  Recommended:\n");
    console.log(formatResolved(result.recommended, 1));
    if (result.alternatives.length > 0) {
        console.log("\n  Alternatives:\n");
        result.alternatives.forEach((api, i) => console.log(formatResolved(api, i + 2)));
    }
    console.log();
}
async function cmdDetail(decixa, id, flags) {
    const api = await decixa.detail(id);
    if (flags.json) {
        console.log(JSON.stringify(api, null, 2));
        return;
    }
    console.log(`
  ${api.name}
  ${"─".repeat(api.name.length)}
  ${api.description}

  Endpoint:      ${api.endpoint}
  Capability:    ${api.capability ?? "—"}
  Tags:          ${api.tags.join(", ") || "—"}
  Price:         ${formatPrice(api.pricing)}
  Trust Score:   ${api.trust_score}
  Uptime (7d):   ${api.trust_evidence.uptime_7d !== null ? `${api.trust_evidence.uptime_7d}%` : "—"}
  P95 Latency:   ${api.trust_evidence.p95_latency_ms !== null ? `${api.trust_evidence.p95_latency_ms}ms` : "—"}
  x402 Verified: ${api.trust_evidence.payment_req_parsed ? "Yes" : "No"}
  Latency Tier:  ${api.agent_compatibility.latency_tier ?? "—"}
  Exec Mode:     ${api.agent_compatibility.execution_mode ?? "—"}
  Input Types:   ${api.schema.input_type.join(", ") || "—"}
  Output Types:  ${api.schema.output_type.join(", ") || "—"}
  Spec URL:      ${api.schema.spec_url ?? "—"}
  Provider:      ${api.provider?.name ?? "—"}
  Use Cases:     ${api.use_cases.join("; ") || "—"}
  Decixa URL:    ${api.decixa_url}
`);
}
function cmdCapabilities() {
    console.log("\n  Capabilities:\n");
    CAPABILITIES.forEach(c => console.log(`    - ${c}`));
    console.log(`\n  Usage: decixa resolve <capability> [intent]\n`);
}
// ── Main ──
async function main() {
    const { args, flags } = parseArgs(process.argv.slice(2));
    const command = args[0];
    if (!command || flags.help) {
        console.log(HELP);
        process.exit(0);
    }
    const decixa = new Decixa();
    try {
        switch (command) {
            case "search":
            case "s": {
                const intent = args.slice(1).join(" ");
                if (!intent) {
                    console.error("Usage: decixa search <intent>");
                    process.exit(1);
                }
                await cmdSearch(decixa, intent, flags);
                break;
            }
            case "resolve":
            case "r": {
                if (!args[1]) {
                    console.error("Usage: decixa resolve <capability> [intent]");
                    process.exit(1);
                }
                const intent = args.slice(2).join(" ") || undefined;
                await cmdResolve(decixa, args[1], intent, flags);
                break;
            }
            case "detail":
            case "d": {
                if (!args[1]) {
                    console.error("Usage: decixa detail <id>");
                    process.exit(1);
                }
                await cmdDetail(decixa, args[1], flags);
                break;
            }
            case "capabilities":
            case "caps":
            case "c": {
                cmdCapabilities();
                break;
            }
            default:
                // Treat as search shorthand: `decixa extract social media posts`
                await cmdSearch(decixa, args.join(" "), flags);
        }
    }
    catch (err) {
        console.error(`\n  Error: ${err instanceof Error ? err.message : err}\n`);
        process.exit(1);
    }
}
main();
