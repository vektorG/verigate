import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";

import { ContractAddress, tokenAddressToBase58 } from "@concordium/web-sdk";

import {
  CONCORDIUM_MAINNET_GENESIS_PREFIX,
  CONCORDIUM_NETWORK,
  DEFAULT_AGENT_URI,
} from "../src/ccd/config.js";
import { canonicalJson, sha256Hex, type AgentCard } from "../src/ccd/card.js";
import { buildRegister } from "../src/ccd/registry.js";
import {
  awaitFinalization,
  readAccountSummary,
  readGenesisAndCaipPrefix,
} from "../src/ccd/wallet.js";
import {
  argValue,
  hasFlag,
  loadRuntime,
  readUtf8,
  submitBuiltPayload,
} from "./ccd-common.js";

const CIS8004_INDEX = 12802;
const CIS8_INDEX = 12801;
const EXPLORER_BASE = "https://testnet.ccdscan.io";
const EVIDENCE_PATH = "data/ccd-evidence.json";

interface AgentRecord {
  token_id?: string | number;
  token_address?: string;
  owner_account?: string;
  agent_uri?: string;
  metadata_hash?: string;
  status?: string;
}

interface BadgeJson {
  extension?: Record<string, unknown>;
  registrations_entry?: Record<string, unknown>;
  registration_entry?: Record<string, unknown>;
  [key: string]: unknown;
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) => {
      if (typeof entry === "bigint") return entry.toString();
      if (entry instanceof Uint8Array) return Buffer.from(entry).toString("hex");
      return entry;
    }),
  ) as unknown;
}

function writeEvidence(evidence: Record<string, unknown>): void {
  mkdirSync("data", { recursive: true });
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(jsonSafe(evidence), null, 2)}\n`, "utf8");
}

async function ownedAgents(runtime: ReturnType<typeof loadRuntime>): Promise<AgentRecord[]> {
  const result = await runtime.mcp.callReadTool<unknown>("agents_by_owner", {
    network: runtime.network,
    owner_account: runtime.account,
    limit: 500,
  });
  return Array.isArray(result) ? (result as AgentRecord[]) : [];
}

async function waitForMintedAgent(
  runtime: ReturnType<typeof loadRuntime>,
  known: Set<string>,
): Promise<AgentRecord> {
  let last: AgentRecord[] = [];
  for (let attempt = 0; attempt < 30; attempt += 1) {
    last = await ownedAgents(runtime);
    const minted = last.find((agent) => !known.has(String(agent.token_id)));
    if (minted?.token_id !== undefined) return minted;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  throw new Error(
    `register finalised but no new token_id appeared in agents_by_owner; last=${JSON.stringify(last)}`,
  );
}

/**
 * CIS-2 token addresses are Base58Check(version 02 || uleb(index) || uleb(subindex) ||
 * token-id-bytes). The CIS-8004 registry uses an unsigned 64-bit token id encoded as
 * 8 little-endian bytes in the token address (distinct from the wire TokenIdU64 form
 * used inside contract parameters).
 */
function sdkTokenAddress(tokenId: string): string {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(tokenId));
  return tokenAddressToBase58({
    contract: ContractAddress.create(CIS8004_INDEX, 0),
    id: bytes.toString("hex"),
  });
}

function assertTestnetCaip(value: unknown, path: string, caipPrefix: string): void {
  if (typeof value === "string") {
    if (value.includes(CONCORDIUM_MAINNET_GENESIS_PREFIX)) {
      throw new Error(`${path} contains the mainnet genesis prefix: ${value}`);
    }
    if (value.startsWith("ccd:")) {
      // CAIP-10 uses `ccd:<prefix>:<account|contract>`; CAIP-19 token ids use
      // `ccd:<prefix>/cis-2:<token>`. Both must carry the same testnet prefix.
      if (!value.startsWith(`${caipPrefix}:`) && !value.startsWith(`${caipPrefix}/`)) {
        throw new Error(`${path} does not use testnet CAIP prefix ${caipPrefix}: ${value}`);
      }
      const suffix = value.slice(caipPrefix.length + 1);
      if (/^\d+\.\d+$/.test(suffix)) {
        const allowed = [`${CIS8004_INDEX}.0`, `${CIS8_INDEX}.0`];
        if (!allowed.includes(suffix)) {
          throw new Error(`${path} uses an unexpected contract reference ${suffix}`);
        }
      }
      if (/(?:^|[:/])(?:10082|10081)(?:\.|$)/.test(suffix)) {
        throw new Error(`${path} uses a forbidden mainnet contract index: ${value}`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertTestnetCaip(entry, `${path}[${index}]`, caipPrefix));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      assertTestnetCaip(entry, `${path}.${key}`, caipPrefix);
    }
  }
}

function isConcordiumBadge(extension: unknown): boolean {
  if (!extension || typeof extension !== "object") return false;
  const record = extension as Record<string, unknown>;
  const uri = typeof record.uri === "string" ? record.uri : "";
  return (
    uri.includes("concordium-badge") ||
    (record.params !== null &&
      typeof record.params === "object" &&
      Object.prototype.hasOwnProperty.call(record.params, "tokenAddress"))
  );
}

function mergeBadgeCard(v1Bytes: string, badge: BadgeJson, caipPrefix: string): AgentCard {
  const extension = badge.extension;
  const entry = badge.registrations_entry ?? badge.registration_entry;
  if (!extension || typeof extension !== "object") {
    throw new Error(`get_badge_json returned no extension: ${Object.keys(badge).join(",")}`);
  }
  if (!entry || typeof entry !== "object") {
    throw new Error(
      `get_badge_json returned no registrations_entry: ${Object.keys(badge).join(",")}`,
    );
  }

  assertTestnetCaip(extension, "extension", caipPrefix);
  assertTestnetCaip(entry, "registrations_entry", caipPrefix);

  const card = JSON.parse(v1Bytes) as AgentCard;
  const capabilities =
    card.capabilities && typeof card.capabilities === "object"
      ? ({ ...card.capabilities } as Record<string, unknown>)
      : {};
  const currentExtensions = Array.isArray(capabilities.extensions)
    ? (capabilities.extensions as unknown[])
    : [];
  capabilities.extensions = [
    ...currentExtensions.filter((candidate) => !isConcordiumBadge(candidate)),
    extension,
  ];
  card.capabilities = capabilities;

  const currentRegistrations = Array.isArray(card.registrations)
    ? (card.registrations as unknown[])
    : [];
  card.registrations = [
    ...currentRegistrations.filter(
      (candidate) =>
        !JSON.stringify(candidate).includes(`ccd:${caipPrefix.slice(4)}`) &&
        !JSON.stringify(candidate).includes("concordium"),
    ),
    entry,
  ];
  card.x402Support = false;
  card.active = true;
  assertTestnetCaip(extension, "card.capabilities.extensions[concordium]", caipPrefix);
  assertTestnetCaip(entry, "card.registrations[concordium]", caipPrefix);
  return card;
}

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const broadcast = hasFlag("--broadcast");
  const v1Path = "ui/public/cards/v1.json";
  const v1Bytes = readUtf8(v1Path);
  const v1Hash = sha256Hex(v1Bytes);

  console.log("=== STEP D/E — REGISTER + POST-MINT CARD (PASS 2) ===");
  console.log(`network: ${runtime.network}`);
  console.log(`account: ${runtime.account}`);
  console.log(`v1 file: ${v1Path}`);
  console.log(`v1 sha256: ${v1Hash}`);
  console.log(`agent_uri: ${DEFAULT_AGENT_URI}`);

  const genesis = await readGenesisAndCaipPrefix(runtime.client);
  if (genesis.caipPrefix === `ccd:${CONCORDIUM_MAINNET_GENESIS_PREFIX}`) {
    throw new Error("derived CAIP prefix equals mainnet; refusing to continue");
  }
  console.log(`genesis_hash: ${genesis.genesisHash}`);
  console.log(`caip_prefix: ${genesis.caipPrefix}`);

  const beforeBalance = await readAccountSummary(runtime.client, runtime.account);
  console.log(
    `balance before: ${beforeBalance.balanceCcd} CCD (${beforeBalance.balanceMicroCcd} microCCD), nonce=${beforeBalance.nonce}`,
  );

  const before = await ownedAgents(runtime);
  console.log(`owned agents before: ${json(before)}`);

  const evidence: Record<string, unknown> = {
    network: CONCORDIUM_NETWORK,
    account: runtime.account,
    caip_prefix: genesis.caipPrefix,
    genesis_hash: genesis.genesisHash,
    contracts: { cis8004: `${CIS8004_INDEX}.0`, cis8: `${CIS8_INDEX}.0` },
    card_v1: { path: v1Path, sha256: v1Hash },
  };

  const resumeTx = argValue("--tx")?.trim().replace(/^0x/i, "");
  const explicitTokenId = argValue("--token-id")?.trim();
  let minted: AgentRecord;
  if (resumeTx) {
    if (!/^[0-9a-f]{64}$/.test(resumeTx)) {
      throw new Error("--tx must be a 32-byte transaction hash");
    }
    const ccdscanUrl = `${EXPLORER_BASE}/?dcount=1&dentity=transaction&dhash=${resumeTx}`;
    console.log("idempotency: resuming an already-submitted transaction; no new register");
    console.log(`register tx: ${resumeTx}`);
    console.log(`ccdscan: ${ccdscanUrl}`);
    evidence.register = {
      transaction_hash: resumeTx,
      ccdscan_url: ccdscanUrl,
      resumed: true,
    };
    // Persist the known hash/link before any waiting.
    writeEvidence(evidence);
    const finalization = await awaitFinalization(runtime.client, resumeTx);
    evidence.register = {
      ...(evidence.register as Record<string, unknown>),
      finalization,
    };
    const known = new Set(before.map((agent) => String(agent.token_id)));
    const existing = before.find((agent) => agent.token_id !== undefined);
    if (explicitTokenId) {
      console.log(`using explicit token_id ${explicitTokenId} for resumed transaction`);
      minted = { token_id: explicitTokenId };
    } else if (existing) {
      console.log("idempotency: existing agent found; refusing to register a duplicate");
      minted = existing;
    } else {
      minted = await waitForMintedAgent(runtime, known);
    }
    console.log(`minted token_id: ${minted.token_id}`);
    writeEvidence(evidence);
  } else if (before.length > 0) {
    console.log("idempotency: existing agent(s) found; refusing to register a duplicate");
    const agent = before[0];
    if (agent?.token_id === undefined) {
      throw new Error("existing agent record has no token_id");
    }
    minted = agent;
    evidence.register = {
      skipped: true,
      reason: "agents_by_owner already returned an agent for this account",
    };
  } else {
    const payload = await buildRegister(runtime.mcp, {
      sender: runtime.account,
      agent_uri: DEFAULT_AGENT_URI,
      metadata_hash_hex: v1Hash,
    });
    const summary = await submitBuiltPayload(runtime, payload, broadcast);
    if (!broadcast) return;

    const txHash = summary.transaction_hash;
    if (!txHash) throw new Error("submission returned no transaction hash");
    const ccdscanUrl = `${EXPLORER_BASE}/?dcount=1&dentity=transaction&dhash=${txHash}`;
    evidence.register = {
      transaction_hash: txHash,
      ccdscan_url: ccdscanUrl,
      nonce: summary.nonce,
      expires_at_unix: summary.expires_at_unix,
      suggested_energy: summary.suggested_energy,
      estimated_fee_micro_ccd: summary.estimated_fee_micro_ccd,
      broadcast: true,
    };
    // Persist the hash and explorer link as soon as they exist, before polling.
    writeEvidence(evidence);
    console.log(`register tx: ${txHash}`);
    console.log(`ccdscan: ${ccdscanUrl}`);

    const known = new Set(before.map((agent) => String(agent.token_id)));
    minted = await waitForMintedAgent(runtime, known);
    evidence.register = {
      ...(evidence.register as Record<string, unknown>),
      finalization: summary.finalization,
    };
    console.log(`minted token_id: ${minted.token_id}`);
    writeEvidence(evidence);
  }

  const tokenId = String(minted.token_id);
  const mcpToken = await runtime.mcp.callReadTool<{ token_address?: string }>("token_address", {
    contract_index: CIS8004_INDEX,
    contract_subindex: 0,
    token_id: tokenId,
  });
  const mcpTokenAddress = mcpToken.token_address;
  if (!mcpTokenAddress) throw new Error("MCP token_address returned no token_address");
  const sdkToken = sdkTokenAddress(tokenId);
  if (mcpTokenAddress !== sdkToken) {
    throw new Error(`token_address mismatch: MCP ${mcpTokenAddress} != SDK ${sdkToken}`);
  }

  const agent = await runtime.mcp.callReadTool<Record<string, unknown> | null>("agent_of", {
    network: runtime.network,
    token_id: tokenId,
  });
  if (!agent) throw new Error(`agent_of(${tokenId}) returned no agent`);
  if (agent.owner_account !== runtime.account) {
    throw new Error(`agent_of(${tokenId}) owner ${String(agent.owner_account)} != ${runtime.account}`);
  }
  if (
    typeof agent.metadata_hash_hex === "string" &&
    agent.metadata_hash_hex !== v1Hash
  ) {
    throw new Error(
      `agent_of(${tokenId}) metadata hash ${agent.metadata_hash_hex} != v1 hash ${v1Hash}`,
    );
  }
  const chainTokenAddress =
    typeof agent?.token_address === "string" ? agent.token_address : undefined;
  if (chainTokenAddress && chainTokenAddress !== mcpTokenAddress) {
    throw new Error(
      `agent_of token_address mismatch: chain ${chainTokenAddress} != MCP ${mcpTokenAddress}`,
    );
  }
  console.log(`token_id: ${tokenId}`);
  console.log(`token_address (MCP): ${mcpTokenAddress}`);
  console.log(`token_address (SDK): ${sdkToken}`);
  console.log(`token_address cross-check: MATCH`);
  if (chainTokenAddress) console.log(`token_address (agent_of): ${chainTokenAddress}`);

  const afterBalance = await readAccountSummary(runtime.client, runtime.account);
  console.log(
    `balance after: ${afterBalance.balanceCcd} CCD (${afterBalance.balanceMicroCcd} microCCD), nonce=${afterBalance.nonce}`,
  );

  evidence.agent = {
    token_id: tokenId,
    token_address: mcpTokenAddress,
    token_address_sdk: sdkToken,
    token_address_cross_check: "match",
    ...(chainTokenAddress ? { token_address_chain: chainTokenAddress } : {}),
    owner_account: runtime.account,
  };
  evidence.balance_after = {
    ccd: afterBalance.balanceCcd,
    micro_ccd: afterBalance.balanceMicroCcd.toString(),
    nonce: afterBalance.nonce.toString(),
  };
  writeEvidence(evidence);

  console.log("\n=== STEP E — POST-MINT CARD (PASS 2) ===");
  const badge = await runtime.mcp.callReadTool<BadgeJson>("get_badge_json", {
    network: runtime.network,
    token_address: mcpTokenAddress,
  });
  console.log("get_badge_json:");
  console.log(json(badge));

  const card = mergeBadgeCard(v1Bytes, badge, genesis.caipPrefix);
  const v2Bytes = canonicalJson(card);
  const v2Hash = sha256Hex(v2Bytes);
  const v2Path = "ui/public/cards/v2.json";
  mkdirSync("ui/public/cards", { recursive: true });
  writeFileSync(v2Path, v2Bytes, "utf8");

  console.log(`v2 file: ${v2Path}`);
  console.log(`v2 sha256: ${v2Hash}`);
  console.log(`v2 bytes: ${Buffer.byteLength(v2Bytes, "utf8")}`);
  console.log(`x402Support: ${String(card.x402Support)}`);
  console.log(`active: ${String(card.active)}`);
  console.log("CAIP check: PASS (testnet prefix; contracts 12802.0/12801.0)");

  evidence.card_v2 = {
    path: v2Path,
    sha256: v2Hash,
    bytes: Buffer.byteLength(v2Bytes, "utf8"),
    x402Support: card.x402Support,
    active: card.active,
    caip_prefix: genesis.caipPrefix,
    caip_check: "pass",
    contracts: { cis8004: `${CIS8004_INDEX}.0`, cis8: `${CIS8_INDEX}.0` },
  };
  writeEvidence(evidence);

  console.log("\nNOT pinned. Run scripts/ccd-finalize.ts --step set-uri --broadcast after the operator verifies v2.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
