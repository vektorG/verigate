import { mkdirSync, writeFileSync } from "node:fs";

import {
  DEFAULT_AGENT_URI,
  DEFAULT_CARD_V2_URI,
} from "../src/ccd/config.js";
import {
  applyFirstPassFields,
  buildAgentBadge,
  canonicalJson,
  sha256Hex,
  type AgentCard,
} from "../src/ccd/card.js";
import { buildRegister } from "../src/ccd/registry.js";
import { hasFlag, loadRuntime, readUtf8, submitBuiltPayload } from "./ccd-common.js";

interface AgentRecord {
  token_id?: string | number;
  token_address?: string;
}

async function ownedAgents(runtime: ReturnType<typeof loadRuntime>): Promise<AgentRecord[]> {
  const result = await runtime.mcp.callReadTool<unknown>("agents_by_owner", {
    network: runtime.network,
    owner_account: runtime.account,
    limit: 500,
  });
  return Array.isArray(result) ? (result as AgentRecord[]) : [];
}

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const broadcast = hasFlag("--broadcast");
  const v1Path = "ui/public/cards/v1.json";
  const v1Bytes = readUtf8(v1Path);
  const v1Hash = sha256Hex(v1Bytes);

  console.log("=== STEP D/E — REGISTER + POST-MINT CARD (PASS 2) ===");
  console.log(`v1 file: ${v1Path}`);
  console.log(`v1 sha256: ${v1Hash}`);
  console.log(`agent_uri: ${DEFAULT_AGENT_URI}`);

  const before = await ownedAgents(runtime);
  console.log(`owned agents before: ${JSON.stringify(before, null, 2)}`);

  const payload = await buildRegister(runtime.mcp, {
    sender: runtime.account,
    agent_uri: DEFAULT_AGENT_URI,
    metadata_hash_hex: v1Hash,
  });
  await submitBuiltPayload(runtime, payload, broadcast);
  if (!broadcast) return;

  let after: AgentRecord[] = [];
  for (let attempt = 0; attempt < 20; attempt += 1) {
    after = await ownedAgents(runtime);
    if (after.length > before.length) break;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  const known = new Set(before.map((agent) => String(agent.token_id)));
  const minted = after.find((agent) => !known.has(String(agent.token_id)));
  if (!minted?.token_id) {
    throw new Error("register finalised but no new token_id appeared in agents_by_owner");
  }
  console.log(`minted token_id: ${minted.token_id}`);

  const badge = await buildAgentBadge(runtime.mcp, {
    card_json: v1Bytes,
    owner_account: runtime.account,
    token_id: minted.token_id,
  });
  const card = applyFirstPassFields(JSON.parse(badge.agent_card_json) as AgentCard);
  card.url = DEFAULT_CARD_V2_URI;
  const v2Bytes = canonicalJson(card);
  const v2Hash = sha256Hex(v2Bytes);
  const v2Path = "ui/public/cards/v2.json";
  mkdirSync("ui/public/cards", { recursive: true });
  writeFileSync(v2Path, v2Bytes, "utf8");

  console.log(`v2 file: ${v2Path}`);
  console.log(`v2 agent_uri: ${DEFAULT_CARD_V2_URI}`);
  console.log(`v2 sha256: ${v2Hash}`);
  console.log(`token_address: ${String(badge.token_address)}`);
  console.log("NOT pinned. Run scripts/ccd-finalize.ts --broadcast after the operator verifies v2.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
