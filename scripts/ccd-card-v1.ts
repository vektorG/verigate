import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";

import { CONCORDIUM_NETWORK, DEFAULT_AGENT_URI, requiredEnv } from "../src/ccd/config.js";
import { ConcordiumMcpClient } from "../src/ccd/mcp.js";
import {
  applyFirstPassFields,
  buildAgentCard,
  canonicalJson,
  sha256Hex,
  type AgentCard,
} from "../src/ccd/card.js";

async function main(): Promise<void> {
  const owner = requiredEnv("CONCORDIUM_ACCOUNT");
  const mcpBase = requiredEnv("MCP_BASE");
  const mcp = new ConcordiumMcpClient({ endpoint: `${mcpBase.replace(/\/$/, "")}/mcp` });

  const built = await buildAgentCard(mcp, {
    name: "VeriGate",
    description:
      "Fail-closed pre-sign verification for autonomous agent transactions. VeriGate checks " +
      "executable calldata against a signed mandate before anything is signed or broadcast. " +
      "Concordium is the identity and accountability plane; Sepolia is the execution plane.",
    agent_uri: DEFAULT_AGENT_URI,
    owner_account: owner,
    version: "1.0.0",
    skills: [
      {
        id: "calldata-verification",
        name: "Pre-sign calldata verification",
        description:
          "Decode Universal Router calldata and verify recipient, amount, path, deadline and per-hop slippage floors against a signed mandate.",
        tags: ["ethereum", "sepolia", "uniswap", "calldata"],
      },
      {
        id: "mandate-policy",
        name: "Mandate policy enforcement",
        description:
          "Enforce token, router, recipient, amount, deadline, daily-cap and quote-divergence policy fail-closed.",
        tags: ["eip-712", "policy", "security"],
      },
      {
        id: "agent-identity",
        name: "Concordium agent identity",
        description:
          "Anchor the agent's off-chain card to a CIS-8004 identity and a CIS-8 external-key binding on Concordium testnet.",
        tags: ["concordium", "cis-8004", "cis-8"],
      },
    ],
    provider: {
      organization: "VeriGate",
      url: "https://github.com/vektorG/verigate",
    },
    documentation_url: "https://github.com/vektorG/verigate",
    services: {
      homepage: "https://vektorg.github.io/verigate/",
      repository: "https://github.com/vektorG/verigate",
    },
    token_id: null,
  });

  const card = applyFirstPassFields(JSON.parse(built.agent_card_json) as AgentCard);
  const badgeParams = (
    card.capabilities as { extensions?: Array<{ params?: { tokenAddress?: unknown } }> } | undefined
  )?.extensions?.[0]?.params;
  if (badgeParams?.tokenAddress !== null) {
    throw new Error("first-pass card must have badge params.tokenAddress === null");
  }
  if (card.x402Support !== false || card.active !== true) {
    throw new Error("first-pass card must set x402Support=false and active=true");
  }

  const bytes = canonicalJson(card);
  const outputPath = new URL("../ui/public/cards/v1.json", import.meta.url);
  mkdirSync(new URL("../ui/public/cards", import.meta.url), { recursive: true });
  writeFileSync(outputPath, bytes, "utf8");

  console.log("=== STEP C — CARD PASS 1 (PRE-MINT) ===");
  console.log(`network: ${CONCORDIUM_NETWORK}`);
  console.log(`agent_uri: ${DEFAULT_AGENT_URI}`);
  console.log(`file: ui/public/cards/v1.json`);
  console.log(`bytes: ${Buffer.byteLength(bytes, "utf8")}`);
  console.log(`x402Support: ${String(card.x402Support)}`);
  console.log(`active: ${String(card.active)}`);
  console.log(`tokenAddress: ${String(badgeParams?.tokenAddress)}`);
  console.log(`mcp_metadata_hash_hex: ${built.metadata_hash_hex}`);
  console.log(`served_bytes_sha256: ${sha256Hex(bytes)}`);
  console.log("\n--- exact card bytes ---");
  process.stdout.write(bytes);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
