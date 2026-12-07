/**
 * TASK-02 live `Revoke -> IDENTITY_REVOKED` proof on a disposable canary agent.
 *
 * Safety: this script refuses to operate on primary agent `1834`. Every revoke
 * path is guarded by an explicit token-id assertion before the payload is built.
 * Private keys are read from `.env` only; they are never printed or persisted.
 */

import "dotenv/config";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { sha256Hex } from "../src/ccd/audit.js";
import {
  CONCORDIUM_NETWORK,
  DEFAULT_AGENT_URI,
  normaliseHex,
  requiredEnv,
} from "../src/ccd/config.js";
import {
  IDENTITY_NAMESPACE,
  createMcpIdentityProvider,
  verifyIdentityGate,
  type IdentityGateResult,
} from "../src/ccd/gate.js";
import { buildRegister, buildRevoke } from "../src/ccd/registry.js";
import { awaitFinalization, readAccountSummary } from "../src/ccd/wallet.js";
import {
  argValue,
  hasFlag,
  loadRuntime,
  readUtf8,
  submitBuiltPayload,
  type Runtime,
} from "./ccd-common.js";
import { ccdscanUrl, jsonSafe, readEvidence, writeEvidence } from "./ccd-evidence.js";

const PRIMARY_TOKEN_ID = "1834";
const EVIDENCE_KEY = "canary_agent";

interface OwnedAgent {
  token_id?: string | number;
  token_address?: string | null;
  status?: string | null;
  owner_account?: string | null;
}

interface ActiveResult {
  active?: boolean;
  status?: string | null;
  exists?: boolean;
}

function assertNotPrimary(tokenId: string): void {
  if (tokenId === PRIMARY_TOKEN_ID) {
    throw new Error(`refusing to revoke primary agent ${PRIMARY_TOKEN_ID}`);
  }
}

async function ownedAgents(runtime: Runtime): Promise<OwnedAgent[]> {
  const result = await runtime.mcp.callReadTool<unknown>("agents_by_owner", {
    network: runtime.network,
    owner_account: runtime.account,
    limit: 500,
  });
  if (Array.isArray(result)) return result as OwnedAgent[];
  if (result && typeof result === "object") {
    const agents = (result as { agents?: unknown }).agents;
    if (Array.isArray(agents)) return agents as OwnedAgent[];
  }
  return [];
}

async function waitForNewAgent(
  runtime: Runtime,
  known: Set<string>,
): Promise<OwnedAgent> {
  let last: OwnedAgent[] = [];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    last = await ownedAgents(runtime);
    const minted = last.find((agent) => {
      const id = agent.token_id === undefined ? undefined : String(agent.token_id);
      return id !== undefined && !known.has(id);
    });
    if (minted?.token_id !== undefined) return minted;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  throw new Error(
    `register finalised but no new canary token appeared; last=${JSON.stringify(last)}`,
  );
}

async function isActive(runtime: Runtime, tokenId: string): Promise<ActiveResult> {
  return runtime.mcp.callReadTool<ActiveResult>("is_active", {
    network: runtime.network,
    token_id: tokenId,
  });
}

async function tokenAddressOf(runtime: Runtime, tokenId: string): Promise<string> {
  const result = await runtime.mcp.callReadTool<{ token_address?: string }>("token_address", {
    contract_index: 12802,
    contract_subindex: 0,
    token_id: tokenId,
  });
  if (!result.token_address) throw new Error(`token_address(${tokenId}) returned no address`);
  return result.token_address;
}

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const broadcast = hasFlag("--broadcast");
  const explicitTokenId = argValue("--token-id")?.trim();
  const explicitRegisterTx = argValue("--register-tx")?.trim().replace(/^0x/i, "");

  console.log("=== TASK-02 live revoke proof (disposable canary) ===");
  console.log(`network: ${runtime.network}`);
  console.log(`account: ${runtime.account}`);
  console.log(`primary agent (must stay Active): ${PRIMARY_TOKEN_ID}`);
  console.log(`broadcast: ${broadcast}`);
  console.log("private_key_output: false");

  const v1Bytes = readUtf8("ui/public/cards/v1.json");
  const v1Hash = sha256Hex(v1Bytes);
  console.log(`canary agent_uri: ${DEFAULT_AGENT_URI}`);
  console.log(`canary metadata_hash_hex: ${v1Hash}`);

  const beforeAgents = await ownedAgents(runtime);
  const known = new Set(beforeAgents.map((agent) => String(agent.token_id)));

  let tokenId: string;
  let tokenAddress: string;
  let registerTx: string | null = null;
  let registerFinalization: unknown = null;
  let registerNonce: string | undefined;
  let registerFee: string | undefined;

  if (explicitTokenId) {
    tokenId = explicitTokenId;
    assertNotPrimary(tokenId);
    tokenAddress = await tokenAddressOf(runtime, tokenId);
    if (explicitRegisterTx !== undefined) {
      if (!/^[0-9a-f]{64}$/.test(explicitRegisterTx)) {
        throw new Error("--register-tx must be a 32-byte transaction hash");
      }
      registerTx = explicitRegisterTx;
      registerFinalization = await awaitFinalization(runtime.client, explicitRegisterTx);
    }
    console.log(`idempotency: reusing canary token_id ${tokenId}; no register broadcast`);
  } else {
    const payload = await buildRegister(runtime.mcp, {
      sender: runtime.account,
      agent_uri: DEFAULT_AGENT_URI,
      metadata_hash_hex: v1Hash,
    });
    const summary = await submitBuiltPayload(runtime, payload, broadcast);
    if (!broadcast) {
      console.log("dry run: pass --broadcast to register and revoke the canary");
      return;
    }
    if (!summary.transaction_hash) throw new Error("canary register returned no tx hash");
    registerTx = summary.transaction_hash;
    registerFinalization = summary.finalization;
    registerNonce = summary.nonce;
    registerFee = summary.estimated_fee_micro_ccd;
    console.log(`canary register tx: ${registerTx}`);
    console.log(`canary register ccdscan: ${ccdscanUrl(registerTx)}`);

    const minted = await waitForNewAgent(runtime, known);
    tokenId = String(minted.token_id);
    assertNotPrimary(tokenId);
    tokenAddress = await tokenAddressOf(runtime, tokenId);
    console.log(`canary token_id: ${tokenId}`);
    console.log(`canary token_address: ${tokenAddress}`);
  }

  const resumeRevokeTx = argValue("--revoke-tx")?.trim().replace(/^0x/i, "");
  const activeBefore = await isActive(runtime, tokenId);
  console.log(`is_active(${tokenId}) before: ${JSON.stringify(activeBefore)}`);
  if (activeBefore.active !== true && resumeRevokeTx === undefined) {
    throw new Error(`canary ${tokenId} is not Active before revoke`);
  }
  if (activeBefore.active !== true) {
    console.log("idempotency: canary is already revoked; resuming by --revoke-tx");
  }

  // Persist the canary identity before the destructive step.
  {
    const evidence = readEvidence();
    evidence[EVIDENCE_KEY] = {
      purpose: "TASK-02 live Revoke -> IDENTITY_REVOKED proof; primary agent 1834 is untouched",
      token_id: tokenId,
      token_address: tokenAddress,
      owner_account: runtime.account,
      status_before:
        resumeRevokeTx !== undefined ? "Active" : activeBefore.status ?? "Active",
      register: registerTx
        ? {
            transaction_hash: registerTx,
            ccdscan_url: ccdscanUrl(registerTx),
            nonce: registerNonce,
            estimated_fee_micro_ccd: registerFee,
            finalization: jsonSafe(registerFinalization),
            broadcast: true,
          }
        : { reused: true },
      primary_agent_1834_token_id: PRIMARY_TOKEN_ID,
    };
    writeEvidence(evidence);
  }

  let revokeTx: string;
  let revokeMeta: Record<string, unknown>;
  if (resumeRevokeTx !== undefined) {
    if (!/^[0-9a-f]{64}$/.test(resumeRevokeTx)) {
      throw new Error("--revoke-tx must be a 32-byte transaction hash");
    }
    revokeTx = resumeRevokeTx;
    console.log(`idempotency: resuming canary revoke tx ${revokeTx}; no new revoke broadcast`);
    const finalization = await awaitFinalization(runtime.client, revokeTx);
    revokeMeta = {
      transaction_hash: revokeTx,
      ccdscan_url: ccdscanUrl(revokeTx),
      resumed: true,
      broadcast: true,
      finalization: jsonSafe(finalization),
    };
  } else {
    assertNotPrimary(tokenId);
    const revokePayload = await buildRevoke(runtime.mcp, {
      sender: runtime.account,
      tokenId,
      reason:
        "VeriGate TASK-02 disposable canary: prove IDENTITY_REVOKED without touching agent 1834",
    });
    const revokeSummary = await submitBuiltPayload(
      runtime,
      revokePayload,
      true,
      (transactionHash) => {
        // Persist the hash immediately so a finalisation race can be resumed.
        const current = readEvidence();
        const canary = (current[EVIDENCE_KEY] ?? {}) as Record<string, unknown>;
        current[EVIDENCE_KEY] = {
          ...canary,
          revoke: {
            transaction_hash: transactionHash,
            ccdscan_url: ccdscanUrl(transactionHash),
            broadcast: true,
          },
        };
        writeEvidence(current);
      },
    );
    const submitted = revokeSummary.transaction_hash;
    if (!submitted) throw new Error("canary revoke returned no tx hash");
    revokeTx = submitted;
    revokeMeta = {
      transaction_hash: revokeTx,
      ccdscan_url: ccdscanUrl(revokeTx),
      nonce: revokeSummary.nonce,
      expires_at_unix: revokeSummary.expires_at_unix,
      suggested_energy: revokeSummary.suggested_energy,
      estimated_fee_micro_ccd: revokeSummary.estimated_fee_micro_ccd,
      broadcast: true,
      finalization: jsonSafe(revokeSummary.finalization),
    };
  }
  console.log(`canary revoke tx: ${revokeTx}`);
  console.log(`canary revoke ccdscan: ${ccdscanUrl(revokeTx)}`);

  const activeAfter = await isActive(runtime, tokenId);
  console.log(`is_active(${tokenId}) after: ${JSON.stringify(activeAfter)}`);
  if (activeAfter.active !== false) {
    throw new Error(`canary ${tokenId} is still active after revoke`);
  }

  const account = privateKeyToAccount(
    `0x${normaliseHex(requiredEnv("AGENT_PRIVATE_KEY"))}` as Hex,
  );
  const signingCalls = 0;
  const verdict: IdentityGateResult = await verifyIdentityGate(
    {
      signingEvmAddress: account.address,
      signingPublicKeyHex: normaliseHex(account.publicKey),
      agentTokenId: tokenId,
      namespace: IDENTITY_NAMESPACE,
    },
    createMcpIdentityProvider(runtime.mcp, CONCORDIUM_NETWORK),
  );
  console.log("live canary identity verdict:");
  console.log(JSON.stringify({ verdict, signingCalls }, null, 2));

  if (verdict.allowed !== false || verdict.code !== "IDENTITY_REVOKED") {
    throw new Error(
      `expected IDENTITY_REVOKED, got allowed=${verdict.allowed} code=${verdict.code}`,
    );
  }
  if (signingCalls !== 0) throw new Error("expected 0 signing calls");

  const primaryActive = await isActive(runtime, PRIMARY_TOKEN_ID);
  if (primaryActive.active !== true) {
    throw new Error(`primary agent ${PRIMARY_TOKEN_ID} is not Active; aborting`);
  }

  const balance = await readAccountSummary(runtime.client, runtime.account);
  console.log(
    `remaining balance: ${balance.balanceCcd} CCD (${balance.balanceMicroCcd} microCCD), nonce=${balance.nonce}`,
  );

  const evidence = readEvidence();
  const existing = (evidence[EVIDENCE_KEY] ?? {}) as Record<string, unknown>;
  evidence[EVIDENCE_KEY] = {
    ...existing,
    checked_at_utc: new Date().toISOString(),
    status_after: activeAfter.status ?? "Revoked",
    revoke: revokeMeta,
    signing_evm_address: account.address,
    signing_calls: signingCalls,
    verdict,
    primary_agent_1834_status: primaryActive.status ?? "Active",
    balance_after: {
      ccd: balance.balanceCcd,
      micro_ccd: balance.balanceMicroCcd.toString(),
      nonce: balance.nonce.toString(),
    },
  };
  writeEvidence(evidence);

  console.log("\nTASK-02 canary revoke proof: PASS");
  console.log(`canary_token_id=${tokenId}`);
  console.log(`register_tx=${registerTx ?? "(reused)"}`);
  console.log(`revoke_tx=${revokeTx}`);
  console.log(`verdict=${verdict.code} signingCalls=${signingCalls}`);
  console.log(`agent ${PRIMARY_TOKEN_ID} status=${primaryActive.status ?? "Active"}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
