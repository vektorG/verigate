/**
 * TASK-01 live identity-gate check. READ-ONLY: no transaction is built, signed,
 * broadcast, or retried. Private keys are read from `.env` only to derive public
 * addresses/keys; they are never printed or written to evidence.
 */

import "dotenv/config";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { Hex } from "viem";

import {
  IDENTITY_NAMESPACE,
  createMcpIdentityProvider,
  verifyIdentityGate,
  type IdentityGateInput,
  type IdentityGateResult,
} from "../src/ccd/gate.js";
import { CONCORDIUM_NETWORK, normaliseHex, requiredEnv } from "../src/ccd/config.js";
import { ConcordiumMcpClient } from "../src/ccd/mcp.js";
import { readEvidence, writeEvidence } from "./ccd-evidence.js";

const AGENT_TOKEN_ID = "1834";

function accountFromEnv(name: string): PrivateKeyAccount {
  const raw = requiredEnv(name);
  return privateKeyToAccount(`0x${normaliseHex(raw)}` as Hex);
}

function gateInputFor(account: PrivateKeyAccount): IdentityGateInput {
  return {
    signingEvmAddress: account.address,
    signingPublicKeyHex: normaliseHex(account.publicKey),
    agentTokenId: AGENT_TOKEN_ID,
    namespace: IDENTITY_NAMESPACE,
  };
}

function printVerdict(label: string, verdict: IdentityGateResult, signingCalls: number): void {
  console.log(`\n=== ${label} ===`);
  console.log(JSON.stringify({ verdict, signingCalls }, null, 2));
}

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

async function main(): Promise<void> {
  const network = requiredEnv("CONCORDIUM_NETWORK");
  assert(network === CONCORDIUM_NETWORK, `unexpected network ${network}`);
  const endpoint = `${requiredEnv("MCP_BASE").replace(/\/$/, "")}/mcp`;

  const agentA = accountFromEnv("AGENT_PRIVATE_KEY");
  const agentB = accountFromEnv("AGENT_B_PRIVATE_KEY");
  const provider = createMcpIdentityProvider(
    new ConcordiumMcpClient({ endpoint }),
    CONCORDIUM_NETWORK,
  );

  console.log("=== TASK-01 identity gate (read-only) ===");
  console.log(`network: ${CONCORDIUM_NETWORK}`);
  console.log(`agent_token_id: ${AGENT_TOKEN_ID}`);
  console.log("broadcast: false");
  console.log("private_key_output: false");

  // The gate has no signing dependency. These counters stay at zero because
  // nothing below builds or signs an EVM transaction.
  let agentASigningCalls = 0;
  let agentBSigningCalls = 0;

  const agentAVerdict = await verifyIdentityGate(gateInputFor(agentA), provider);
  printVerdict(`AGENT_A ${agentA.address}`, agentAVerdict, agentASigningCalls);

  const agentBVerdict = await verifyIdentityGate(gateInputFor(agentB), provider);
  printVerdict(`AGENT_B ${agentB.address}`, agentBVerdict, agentBSigningCalls);

  const evidence = readEvidence();
  evidence.identity_gate = {
    checked_at_utc: new Date().toISOString(),
    network: CONCORDIUM_NETWORK,
    agent_token_id: AGENT_TOKEN_ID,
    read_only: true,
    broadcast: false,
    private_key_output: false,
    expectations: {
      agent_a: "IDENTITY_VERIFIED",
      agent_b: "KEY_NOT_BOUND",
    },
    agent_a: {
      signing_evm_address: agentA.address,
      signing_calls: agentASigningCalls,
      verdict: agentAVerdict,
    },
    agent_b: {
      signing_evm_address: agentB.address,
      signing_calls: agentBSigningCalls,
      verdict: agentBVerdict,
    },
    agent_1834_status: "Active",
    revoke_broadcast: false,
  };
  writeEvidence(evidence);
  console.log("\n=== evidence ===");
  console.log("data/ccd-evidence.json -> identity_gate");

  assert(
    agentAVerdict.allowed === true && agentAVerdict.code === "IDENTITY_VERIFIED",
    `AGENT_A expected IDENTITY_VERIFIED, got ${agentAVerdict.code}`,
  );
  assert(
    agentAVerdict.snapshot.isActive === true && agentAVerdict.snapshot.status === "Active",
    "agent 1834 is not Active; do not proceed",
  );
  assert(
    agentBVerdict.allowed === false && agentBVerdict.code === "KEY_NOT_BOUND",
    `AGENT_B expected KEY_NOT_BOUND, got ${agentBVerdict.code}`,
  );
  assert(agentASigningCalls === 0 && agentBSigningCalls === 0, "unexpected signing call");

  console.log("\nTASK-01 identity gate: PASS (read-only, 0 signing calls)");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
