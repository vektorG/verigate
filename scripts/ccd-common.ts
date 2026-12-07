import "dotenv/config";
import { readFileSync } from "node:fs";

import { ContractAddress } from "@concordium/web-sdk";

import { CONCORDIUM_NETWORK, requiredEnv } from "../src/ccd/config.js";
import type { BuiltPayload } from "../src/ccd/registry.js";
import { ConcordiumMcpClient } from "../src/ccd/mcp.js";
import {
  awaitFinalization,
  createTestnetClient,
  estimateFeeMicroCcd,
  prepareUpdateTransaction,
  readAccountSummary,
  submitPreparedTransaction,
} from "../src/ccd/wallet.js";

export interface Runtime {
  network: string;
  account: string;
  signingKey: string;
  grpcEndpoint: string;
  mcpBase: string;
  agentPrivateKey: string;
  mcp: ConcordiumMcpClient;
  client: ReturnType<typeof createTestnetClient>;
}

export function loadRuntime(): Runtime {
  const network = requiredEnv("CONCORDIUM_NETWORK");
  if (network !== CONCORDIUM_NETWORK) {
    throw new Error(`unexpected CONCORDIUM_NETWORK ${network}; expected ${CONCORDIUM_NETWORK}`);
  }
  const account = requiredEnv("CONCORDIUM_ACCOUNT");
  const signingKey = requiredEnv("CONCORDIUM_SIGNING_KEY");
  const grpcEndpoint = requiredEnv("GRPC_ENDPOINT");
  const mcpBase = requiredEnv("MCP_BASE");
  const agentPrivateKey = requiredEnv("AGENT_PRIVATE_KEY");
  return {
    network,
    account,
    signingKey,
    grpcEndpoint,
    mcpBase,
    agentPrivateKey,
    mcp: new ConcordiumMcpClient({ endpoint: `${mcpBase.replace(/\/$/, "")}/mcp` }),
    client: createTestnetClient(grpcEndpoint),
  };
}

export function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

export function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

export function readUtf8(path: string): string {
  return readFileSync(path, "utf8");
}

/** JSON-safe view for console/evidence output: no BigInt or raw byte leaks. */
export function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) => {
      if (typeof entry === "bigint") return entry.toString();
      if (entry instanceof Uint8Array) return Buffer.from(entry).toString("hex");
      return entry;
    }),
  ) as unknown;
}

export interface SubmitSummary {
  broadcast: boolean;
  contract: string;
  receive_name: string;
  parameter_hex: string;
  suggested_energy: number;
  estimated_fee_micro_ccd?: string;
  transaction_hash?: string;
  expires_at_unix?: string;
  nonce?: string;
  finalization?: unknown;
}

/**
 * Prints the exact built payload. With `--broadcast`, signs once and submits once.
 * There is no automatic retry on submission.
 */
export async function submitBuiltPayload(
  runtime: Runtime,
  payload: BuiltPayload,
  broadcast: boolean,
  onSubmitted?: (transactionHash: string, summary: SubmitSummary) => void | Promise<void>,
): Promise<SubmitSummary> {
  const summary: SubmitSummary = {
    broadcast,
    contract: `${payload.contract_address.index},${payload.contract_address.subindex}`,
    receive_name: payload.receive_name,
    parameter_hex: payload.parameter_hex,
    suggested_energy: payload.suggested_energy,
  };

  const prepared = await prepareUpdateTransaction({
    client: runtime.client,
    senderAccount: runtime.account,
    signingKeyHex: runtime.signingKey,
    contract: ContractAddress.create(
      payload.contract_address.index,
      payload.contract_address.subindex,
    ),
    receiveName: payload.receive_name,
    parameterHex: payload.parameter_hex,
    executionEnergy: payload.suggested_energy,
    expirySeconds: 300,
  });
  summary.estimated_fee_micro_ccd = (
    await estimateFeeMicroCcd(runtime.client, prepared.totalEnergy)
  ).toString();
  summary.expires_at_unix = prepared.expiresAtUnix.toString();
  summary.nonce = prepared.nonce.toString();

  console.log(JSON.stringify({ plan: summary }, null, 2));
  if (broadcast) {
    summary.transaction_hash = await submitPreparedTransaction(runtime.client, prepared);
    console.log(`submitted: ${summary.transaction_hash}`);
    if (onSubmitted) await onSubmitted(summary.transaction_hash, summary);
    summary.finalization = await awaitFinalization(runtime.client, summary.transaction_hash);
    console.log(JSON.stringify({ finalized: jsonSafe(summary.finalization) }, null, 2));
  } else {
    console.log("dry run: no transaction broadcast (pass --broadcast to send)");
  }
  return summary;
}

export async function accountNonce(runtime: Runtime): Promise<bigint> {
  return (await readAccountSummary(runtime.client, runtime.account)).nonce;
}
