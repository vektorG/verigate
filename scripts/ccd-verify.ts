import { CONCORDIUM_MAINNET_GENESIS_PREFIX } from "../src/ccd/config.js";
import { externalKeyForAgentA } from "../src/ccd/cis8.js";
import { readAccountSummary, readGenesisAndCaipPrefix } from "../src/ccd/wallet.js";
import { argValue, loadRuntime } from "./ccd-common.js";
import { ccdscanUrl, readEvidence, updateTransaction } from "./ccd-evidence.js";

const EXPECTED_TOKEN_ADDRESS = "JyP9UgQ9qgJz4j5ahR1gb";
const TX_KEYS = ["register", "set_agent_uri", "cis8_register", "set_external_reference"] as const;

interface CheckBadgeResult {
  badge_valid?: boolean;
  extension_conformant?: boolean;
  verification_present?: boolean;
  issues?: unknown[];
  checks?: Record<string, unknown>;
}

interface VerifyCardResult {
  match?: boolean | null;
  on_chain_uri?: string;
  on_chain_hash_hex?: string;
  fetched?: { http_status?: number; byte_length?: number; sha256_hex?: string };
}

async function resolveTokenId(runtime: ReturnType<typeof loadRuntime>): Promise<string> {
  const explicit = argValue("--token-id");
  if (explicit) return explicit;
  const owned = await runtime.mcp.callReadTool<unknown>("agents_by_owner", {
    network: runtime.network,
    owner_account: runtime.account,
    limit: 500,
  });
  const agents = Array.isArray(owned) ? (owned as Array<{ token_id?: string | number }>) : [];
  if (agents.length !== 1 || agents[0]?.token_id === undefined) {
    throw new Error("pass --token-id (owned agent count is not exactly one)");
  }
  return String(agents[0].token_id);
}

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

function printSection(title: string): void {
  console.log(`\n=== ${title} ===`);
}

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const tokenId = await resolveTokenId(runtime);
  const evidence = readEvidence();

  printSection("STEP K — VERIFY (READ-ONLY)");
  console.log(`network: ${runtime.network}`);
  console.log(`account: ${runtime.account}`);
  console.log(`token_id: ${tokenId}`);

  const genesis = await readGenesisAndCaipPrefix(runtime.client);
  assert(
    genesis.caipPrefix !== `ccd:${CONCORDIUM_MAINNET_GENESIS_PREFIX}`,
    "derived CAIP prefix equals mainnet",
  );
  console.log(`genesis_hash: ${genesis.genesisHash}`);
  console.log(`caipPrefix: ${genesis.caipPrefix}`);
  console.log(`last_finalized_height: ${genesis.lastFinalizedHeight}`);

  printSection("Agent record");
  const agent = await runtime.mcp.callReadTool<Record<string, unknown> | null>("agent_of", {
    network: runtime.network,
    token_id: tokenId,
  });
  assert(agent !== null, `agent_of(${tokenId}) returned null`);
  const agentRecord = agent as Record<string, unknown>;
  assert(agentRecord.status === "Active", `agent status ${String(agentRecord.status)} != Active`);
  assert(
    agentRecord.token_address === EXPECTED_TOKEN_ADDRESS,
    `token_address ${String(agentRecord.token_address)} != ${EXPECTED_TOKEN_ADDRESS}`,
  );
  assert(
    agentRecord.owner_account === runtime.account,
    "agent owner does not match configured account",
  );
  console.log(JSON.stringify(agentRecord, null, 2));

  const active = await runtime.mcp.callReadTool<Record<string, unknown>>("is_active", {
    network: runtime.network,
    token_id: tokenId,
  });
  assert(active.active === true && active.status === "Active", "is_active did not report Active");
  console.log(`is_active: ${JSON.stringify(active)}`);

  printSection("Card verification");
  const card = await runtime.mcp.callReadTool<VerifyCardResult>("verify_agent_card", {
    network: runtime.network,
    token_id: tokenId,
    fetch: true,
  });
  console.log(JSON.stringify(card, null, 2));
  assert(card.match === true, "verify_agent_card match != true");
  assert(
    card.fetched?.sha256_hex === card.on_chain_hash_hex,
    "served card SHA-256 != on-chain metadata hash",
  );

  printSection("Badge verification");
  const badge = await runtime.mcp.callReadTool<CheckBadgeResult>("check_badge", {
    id: EXPECTED_TOKEN_ADDRESS,
    network: runtime.network,
  });
  console.log(JSON.stringify(badge, null, 2));
  const extensionConformant =
    badge.extension_conformant === true || badge.checks?.extension_conformant === true;
  const verificationPresent =
    badge.verification_present === true || badge.checks?.verification_present === true;
  assert(badge.badge_valid === true, "check_badge badge_valid != true");
  assert(extensionConformant, "check_badge extension_conformant != true");
  assert(verificationPresent, "check_badge verification_present != true");
  assert(Array.isArray(badge.issues) && badge.issues.length === 0, "check_badge issues is not empty");
  console.log(
    `badge verdict: badge_valid=${String(badge.badge_valid)} extension_conformant=${String(extensionConformant)} verification_present=${String(verificationPresent)} issues=${JSON.stringify(badge.issues)}`,
  );

  printSection("Agent wallet");
  const wallet = await runtime.mcp.callReadTool<Record<string, unknown> | null>("get_agent_wallet", {
    network: runtime.network,
    token_id: tokenId,
  });
  console.log(JSON.stringify(wallet, null, 2));
  assert(typeof wallet?.agent_wallet === "string", "get_agent_wallet returned no wallet");
  console.log(
    "note: Step H was skipped by operator decision; CIS-8004 setAgentWallet only accepts a Concordium AccountAddress + ed25519 proof, not AGENT_A's EVM address.",
  );

  printSection("CIS-8 binding");
  const externalKey = externalKeyForAgentA(runtime.agentPrivateKey);
  const registration = await runtime.mcp.callReadTool<Record<string, unknown> | null>("owner_of_key", {
    network: runtime.network,
    external_key: externalKey,
  });
  console.log("owner_of_key:");
  console.log(JSON.stringify(registration, null, 2));
  assert(registration !== null, "owner_of_key returned null");
  const registrationRecord = registration as Record<string, unknown>;
  assert(registrationRecord.owner === runtime.account, "owner_of_key owner != configured account");
  assert(registrationRecord.status === "Active", "owner_of_key status != Active");

  const externalReference = {
    contract_address: { index: 12801, subindex: 0 },
    kind: "Cis8" as const,
    key: externalKey,
  };
  const byReference = await runtime.mcp.callReadTool<Record<string, unknown> | null>(
    "agent_by_external_reference",
    { network: runtime.network, external_reference: externalReference },
  );
  console.log("agent_by_external_reference:");
  console.log(JSON.stringify(byReference, null, 2));
  assert(String(byReference?.token_id) === tokenId, "agent_by_external_reference token_id mismatch");

  printSection("Balance");
  const balance = await readAccountSummary(runtime.client, runtime.account);
  console.log(
    `remaining: ${balance.balanceCcd} CCD (${balance.balanceMicroCcd} microCCD), nonce=${balance.nonce}`,
  );

  printSection("Transactions");
  for (const key of TX_KEYS) {
    const entry =
      typeof evidence[key] === "object" && evidence[key] !== null
        ? (evidence[key] as Record<string, unknown>)
        : undefined;
    const hash = typeof entry?.transaction_hash === "string" ? entry.transaction_hash : undefined;
    if (!hash) {
      console.log(`${key}: (no recorded transaction)`);
      continue;
    }
    assert(/^[0-9a-f]{64}$/.test(hash), `${key} transaction hash is not 32-byte hex`);
    const link = typeof entry?.ccdscan_url === "string" ? entry.ccdscan_url : ccdscanUrl(hash);
    console.log(`${key}: ${hash}`);
    console.log(`  ${link}`);
  }

  updateTransaction("verification", {
    checked_at_utc: new Date().toISOString(),
    token_id: tokenId,
    token_address: EXPECTED_TOKEN_ADDRESS,
    status: agentRecord.status,
    card_match: card.match,
    card_sha256: card.fetched?.sha256_hex,
    badge_valid: badge.badge_valid,
    extension_conformant: extensionConformant,
    verification_present: verificationPresent,
    issues: badge.issues,
    agent_wallet: (wallet as Record<string, unknown>).agent_wallet,
    agent_wallet_note:
      "Step H skipped: CIS-8004 setAgentWallet requires a Concordium AccountAddress and ed25519 proof; AGENT_A is an EVM address.",
    cis8_owner: registrationRecord.owner,
    cis8_status: registrationRecord.status,
    external_reference_token_id: byReference?.token_id,
    caip_prefix: genesis.caipPrefix,
    remaining_ccd: balance.balanceCcd,
    remaining_micro_ccd: balance.balanceMicroCcd.toString(),
    nonce: balance.nonce.toString(),
  });

  console.log("\nSTEP K: PASS");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
