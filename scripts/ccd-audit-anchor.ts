/**
 * TASK-02 EU AI Act Article 12 audit anchor.
 *
 * Builds the audit journal from live VeriGate evidence (AGENT_A verified,
 * AGENT_B not bound, canary revoked), writes JSON/CSV, anchors the Merkle root
 * on primary agent `1834` via `CIS-8004.setMetadata`, then confirms the value
 * with `get_metadata`. It never calls revoke.
 */

import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";

import {
  ARTICLE12_REGULATION,
  canonicalAuditJson,
  computeAuditMerkleRoot,
  createAuditEntry,
  exportArticle12Csv,
  exportArticle12Json,
  sha256Hex,
  type AuditAnchorMeta,
  type AuditEntry,
} from "../src/ccd/audit.js";
import { normaliseHex } from "../src/ccd/config.js";
import { buildSetMetadata } from "../src/ccd/registry.js";
import { readAccountSummary } from "../src/ccd/wallet.js";
import { hasFlag, loadRuntime, submitBuiltPayload } from "./ccd-common.js";
import { ccdscanUrl, jsonSafe, readEvidence, writeEvidence } from "./ccd-evidence.js";

const PRIMARY_TOKEN_ID = "1834";
const METADATA_KEY = "verigate.audit.merkle_root";
const JSON_PATH = "data/audit-article12.json";
const CSV_PATH = "data/audit-article12.csv";

interface StoredSnapshot {
  namespace?: string;
  tokenAddress?: string | null;
  agentOwnerAccount?: string | null;
  [key: string]: unknown;
}

interface StoredVerdict {
  allowed: boolean;
  code: string;
  reasons: string[];
  snapshot: StoredSnapshot;
}

interface StoredGateDecision {
  signing_evm_address: string;
  signing_calls: number;
  verdict: StoredVerdict;
}

interface StoredIdentityGate {
  checked_at_utc?: string;
  agent_a?: StoredGateDecision;
  agent_b?: StoredGateDecision;
}

interface StoredCanary {
  checked_at_utc?: string;
  token_id?: string;
  token_address?: string;
  owner_account?: string;
  signing_evm_address?: string;
  signing_calls?: number;
  revoke?: { transaction_hash?: string };
  verdict?: StoredVerdict;
}

function stringField(record: Record<string, unknown> | undefined, key: string): string {
  const value = record?.[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`missing string field ${key} in evidence; run the live scripts first`);
  }
  return value;
}

function decisionEntry(
  id: string,
  timestamp: string,
  tokenId: string,
  tokenAddress: string,
  decision: StoredGateDecision,
  txHash: string | null,
): AuditEntry {
  const verdict = decision.verdict;
  if (!verdict || !verdict.snapshot) throw new Error(`${id}: verdict snapshot missing`);
  return createAuditEntry({
    id,
    timestamp,
    regulation: ARTICLE12_REGULATION,
    agentTokenId: tokenId,
    tokenAddress,
    concordiumOwner: stringField(
      verdict.snapshot as Record<string, unknown>,
      "agentOwnerAccount",
    ),
    namespace: verdict.snapshot.namespace ?? "eip155:11155111",
    signingEvmAddress: decision.signing_evm_address,
    mandateHash: sha256Hex(canonicalAuditJson(verdict.snapshot)),
    identityVerdictCode: verdict.code,
    identityAllowed: verdict.allowed,
    swapVerdict: null,
    signingCalls: decision.signing_calls,
    txHash,
  });
}

function buildEntries(evidence: Record<string, unknown>): AuditEntry[] {
  const identity = evidence.identity_gate as StoredIdentityGate | undefined;
  if (!identity?.agent_a || !identity.agent_b) {
    throw new Error("evidence.identity_gate is missing; run scripts/ccd-gate-check.ts first");
  }
  const canary = evidence.canary_agent as StoredCanary | undefined;
  if (!canary?.verdict || canary.token_id === undefined || canary.revoke?.transaction_hash === undefined) {
    throw new Error("evidence.canary_agent is missing; run scripts/ccd-revoke-demo.ts --broadcast first");
  }
  if (canary.token_id === PRIMARY_TOKEN_ID) {
    throw new Error("canary evidence points at primary agent 1834; refusing to build audit log");
  }

  const identityTimestamp = identity.checked_at_utc ?? new Date().toISOString();
  const agentAToken = stringField(
    identity.agent_a.verdict.snapshot as Record<string, unknown>,
    "tokenAddress",
  );
  const agentBToken = stringField(
    identity.agent_b.verdict.snapshot as Record<string, unknown>,
    "tokenAddress",
  );

  return [
    decisionEntry(
      `verigate-${PRIMARY_TOKEN_ID}-agent-a-identity-verified`,
      identityTimestamp,
      PRIMARY_TOKEN_ID,
      agentAToken,
      identity.agent_a,
      null,
    ),
    decisionEntry(
      `verigate-${PRIMARY_TOKEN_ID}-agent-b-key-not-bound`,
      identityTimestamp,
      PRIMARY_TOKEN_ID,
      agentBToken,
      identity.agent_b,
      null,
    ),
    decisionEntry(
      `verigate-${canary.token_id}-canary-identity-revoked`,
      canary.checked_at_utc ?? new Date().toISOString(),
      canary.token_id,
      canary.token_address ?? agentAToken,
      {
        signing_evm_address: canary.signing_evm_address ?? identity.agent_a.signing_evm_address,
        signing_calls: canary.signing_calls ?? 0,
        verdict: {
          ...canary.verdict,
          snapshot: {
            ...canary.verdict.snapshot,
            // The gate short-circuits at is_active for a revoked agent, so the
            // live evidence stores the known owner/token separately.
            agentOwnerAccount:
              canary.verdict.snapshot.agentOwnerAccount ?? canary.owner_account ?? null,
            tokenAddress:
              canary.verdict.snapshot.tokenAddress ?? canary.token_address ?? agentAToken,
          },
        },
      },
      canary.revoke.transaction_hash,
    ),
  ];
}

function writeArtifacts(entries: AuditEntry[], anchor: AuditAnchorMeta): string {
  mkdirSync("data", { recursive: true });
  const exported = exportArticle12Json(entries, anchor);
  writeFileSync(JSON_PATH, `${JSON.stringify(exported, null, 2)}\n`, "utf8");
  writeFileSync(CSV_PATH, exportArticle12Csv(entries), "utf8");
  return exported.merkleRoot;
}

function readbackHex(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["value_hex", "bytes_hex", "hex", "value"]) {
    const candidate = record[key];
    if (typeof candidate === "string" && /^[0-9a-fA-F]*$/.test(candidate)) {
      return normaliseHex(candidate);
    }
  }
  return null;
}

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const broadcast = hasFlag("--broadcast");
  const evidence = readEvidence();

  console.log("=== TASK-02 EU AI Act Article 12 audit anchor ===");
  console.log(`network: ${runtime.network}`);
  console.log(`primary agent token_id: ${PRIMARY_TOKEN_ID}`);
  console.log(`metadata key: ${METADATA_KEY}`);
  console.log(`broadcast: ${broadcast}`);

  const entries = buildEntries(evidence);
  const merkleRoot = computeAuditMerkleRoot(entries);
  console.log(`audit entries: ${entries.length}`);
  for (const entry of entries) {
    console.log(
      `  ${entry.id}: ${entry.identityVerdictCode} allowed=${String(
        entry.identityAllowed,
      )} hash=${entry.entryHash}`,
    );
  }
  console.log(`merkle root: ${merkleRoot}`);

  const initialAnchor: AuditAnchorMeta = {
    contract: "12802,0",
    tokenId: PRIMARY_TOKEN_ID,
    metadataKey: METADATA_KEY,
    txHash: null,
    ccdscanUrl: null,
  };
  writeArtifacts(entries, initialAnchor);
  console.log(`wrote ${JSON_PATH}`);
  console.log(`wrote ${CSV_PATH}`);

  // The live contract rejects raw non-UTF-8 bytes with `InvalidMetadata` (-7208),
  // so the 64-char hex root is stored as UTF-8 ASCII bytes. `get_metadata`
  // returns those bytes hex-encoded; decoding them yields the root exactly.
  const valueHex = Buffer.from(merkleRoot, "utf8").toString("hex");
  console.log(`metadata value (UTF-8 root, value_hex): ${valueHex}`);
  const payload = await buildSetMetadata(runtime.mcp, {
    sender: runtime.account,
    tokenId: PRIMARY_TOKEN_ID,
    key: METADATA_KEY,
    valueHex,
  });
  const summary = await submitBuiltPayload(runtime, payload, broadcast);
  if (!broadcast) {
    console.log("dry run: pass --broadcast to anchor the Merkle root on-chain");
    return;
  }
  const txHash = summary.transaction_hash;
  if (!txHash) throw new Error("setMetadata submission returned no transaction hash");
  console.log(`setMetadata tx: ${txHash}`);
  console.log(`setMetadata ccdscan: ${ccdscanUrl(txHash)}`);

  const anchor: AuditAnchorMeta = {
    ...initialAnchor,
    txHash,
    ccdscanUrl: ccdscanUrl(txHash),
  };
  const rewrittenRoot = writeArtifacts(entries, anchor);
  if (rewrittenRoot !== merkleRoot) {
    throw new Error("Merkle root changed while rewriting the anchor metadata");
  }

  const readback = await runtime.mcp.callReadTool<unknown>("get_metadata", {
    network: runtime.network,
    token_id: PRIMARY_TOKEN_ID,
    key: METADATA_KEY,
  });
  console.log("get_metadata readback:");
  console.log(JSON.stringify(readback, null, 2));

  const onChainHex = readbackHex(readback);
  const decodedReadback =
    onChainHex === null ? null : Buffer.from(onChainHex, "hex").toString("utf8");
  const readbackMatches =
    onChainHex === merkleRoot ||
    decodedReadback === merkleRoot ||
    JSON.stringify(readback).toLowerCase().includes(merkleRoot.toLowerCase());
  if (!readbackMatches) {
    throw new Error(
      `on-chain metadata does not match local root; on-chain=${String(
        onChainHex,
      )} decoded=${String(decodedReadback)} local=${merkleRoot}`,
    );
  }
  console.log(
    `get_metadata readback match: ${
      onChainHex === merkleRoot || decodedReadback === merkleRoot
        ? "MATCH"
        : "MATCH (embedded)"
    }`,
  );

  const balance = await readAccountSummary(runtime.client, runtime.account);
  console.log(
    `remaining balance: ${balance.balanceCcd} CCD (${balance.balanceMicroCcd} microCCD), nonce=${balance.nonce}`,
  );

  const latest = readEvidence();
  latest.audit_anchor = {
    anchored_at_utc: new Date().toISOString(),
    regulation: ARTICLE12_REGULATION,
    contract: anchor.contract,
    agent_token_id: PRIMARY_TOKEN_ID,
    metadata_key: METADATA_KEY,
    merkle_root: merkleRoot,
    metadata_value_hex: valueHex,
    metadata_value_encoding: "utf8-ascii-hex",
    entry_count: entries.length,
    transaction_hash: txHash,
    ccdscan_url: ccdscanUrl(txHash),
    nonce: summary.nonce,
    expires_at_unix: summary.expires_at_unix,
    suggested_energy: summary.suggested_energy,
    estimated_fee_micro_ccd: summary.estimated_fee_micro_ccd,
    finalization: jsonSafe(summary.finalization),
    get_metadata_readback: jsonSafe(readback),
    readback_match: true,
    audit_json: JSON_PATH,
    audit_csv: CSV_PATH,
    balance_after: {
      ccd: balance.balanceCcd,
      micro_ccd: balance.balanceMicroCcd.toString(),
      nonce: balance.nonce.toString(),
    },
  };
  writeEvidence(latest);

  console.log("\nTASK-02 audit anchor: PASS");
  console.log(`merkle_root=${merkleRoot}`);
  console.log(`setMetadata_tx=${txHash}`);
  console.log(`agent ${PRIMARY_TOKEN_ID} metadata readback matches local root`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
