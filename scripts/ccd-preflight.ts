import "dotenv/config";
import { readFileSync } from "node:fs";
import { Energy } from "@concordium/web-sdk";

import {
  CONCORDIUM_MAINNET_GENESIS_PREFIX,
  CONCORDIUM_NETWORK,
  requiredEnv,
} from "../src/ccd/config.js";
import { ConcordiumMcpClient } from "../src/ccd/mcp.js";
import {
  createTestnetClient,
  readAccountSummary,
  readGenesisAndCaipPrefix,
  estimateFeeMicroCcd,
} from "../src/ccd/wallet.js";
import {
  buildCis8CanonicalBytes,
  externalKeyForAgentA,
  CIS8_EXTERNAL_NAMESPACE,
  CIS8_KEY_TYPE,
  CIS8_PROOF_SCHEME,
} from "../src/ccd/cis8.js";
import {
  buildCis8RegisterExternalKey,
  buildRegister,
  buildSetAgentUri,
  buildSetAgentWallet,
  buildSetExternalReference,
  type BuiltPayload,
  type ExternalReferenceCis8,
} from "../src/ccd/registry.js";

interface ToolDefinition {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function readTools(): ToolDefinition[] {
  return JSON.parse(
    readFileSync(new URL("../specs/concordium-tools.json", import.meta.url), "utf8"),
  ) as ToolDefinition[];
}

function printToolSchema(tools: ToolDefinition[], name: string): void {
  const tool = tools.find((entry) => entry.name === name);
  if (!tool) {
    console.log(`tool ${name}: NOT FOUND in specs/concordium-tools.json`);
    return;
  }
  console.log(`\n--- ${name} ---`);
  console.log(`description: ${tool.description ?? ""}`);
  console.log("inputSchema:");
  console.log(json(tool.inputSchema));
}

function printBuilt(label: string, payload: BuiltPayload): void {
  console.log(`\n--- ${label} ---`);
  console.log(
    json({
      contract_address: payload.contract_address,
      receive_name: payload.receive_name,
      parameter_json: payload.parameter_json,
      parameter_hex: payload.parameter_hex,
      suggested_energy: payload.suggested_energy,
      sender: payload.sender,
      notes: payload.notes,
    }),
  );
}

async function tryBuilder(label: string, work: () => Promise<BuiltPayload>): Promise<void> {
  try {
    printBuilt(label, await work());
  } catch (error) {
    console.log(`\n--- ${label} ---`);
    console.log(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function main(): Promise<void> {
  console.log("=== VERIGATE PHASE 1 — G0 + G1 (READ-ONLY, NO TRANSACTIONS) ===");
  console.log(`utc: ${new Date().toISOString()}`);

  const sdkPkg = JSON.parse(
    readFileSync(new URL("../node_modules/@concordium/web-sdk/package.json", import.meta.url), "utf8"),
  ) as { version: string };
  console.log(`@concordium/web-sdk: ${sdkPkg.version}`);

  const network = requiredEnv("CONCORDIUM_NETWORK");
  const account = requiredEnv("CONCORDIUM_ACCOUNT");
  const signingKey = requiredEnv("CONCORDIUM_SIGNING_KEY");
  const grpcEndpoint = requiredEnv("GRPC_ENDPOINT");
  const mcpBase = requiredEnv("MCP_BASE");
  const agentPrivateKey = requiredEnv("AGENT_PRIVATE_KEY");

  console.log(`CONCORDIUM_NETWORK: ${network}`);
  console.log(`MCP_BASE: ${mcpBase}`);
  console.log(`GRPC_ENDPOINT: ${grpcEndpoint}`);
  console.log("CONCORDIUM_SIGNING_KEY: present (value not printed)");
  console.log("AGENT_PRIVATE_KEY: present (value not printed)");
  if (network !== CONCORDIUM_NETWORK) {
    throw new Error(`unexpected CONCORDIUM_NETWORK ${network}; expected ${CONCORDIUM_NETWORK}`);
  }

  const client = createTestnetClient(grpcEndpoint);
  const summary = await readAccountSummary(client, account);
  console.log("\n=== G1.1 ACCOUNT BALANCE ===");
  console.log(
    json({
      address: summary.address,
      balance_ccd: summary.balanceCcd,
      available_balance_ccd: summary.availableBalanceCcd,
      balance_micro_ccd: summary.balanceMicroCcd.toString(),
      nonce: summary.nonce.toString(),
      credential_threshold: summary.credentialThreshold,
      credentials: summary.credentials,
      has_testnet_id_credential: summary.hasTestnetIdCredential,
    }),
  );
  if (!summary.hasTestnetIdCredential) {
    throw new Error("no TESTNET identity credential found on the Concordium account");
  }

  const genesis = await readGenesisAndCaipPrefix(client);
  console.log("\n=== G1.2 GENESIS + CAIP PREFIX ===");
  console.log(
    json({
      genesis_hash: genesis.genesisHash,
      caip_prefix: genesis.caipPrefix,
      first32_hex: genesis.genesisHash.slice(0, 32),
      mainnet_prefix_forbidden: CONCORDIUM_MAINNET_GENESIS_PREFIX,
      last_finalized_block_height: genesis.lastFinalizedHeight.toString(),
    }),
  );
  if (genesis.caipPrefix === `ccd:${CONCORDIUM_MAINNET_GENESIS_PREFIX}`) {
    throw new Error("derived CAIP prefix equals mainnet; refusing to continue");
  }

  const fee = await estimateFeeMicroCcd(client, Energy.create(30_000));
  console.log("\n=== G1.3 NRG / FEE ESTIMATE (30,000 execution NRG) ===");
  console.log(json({ execution_energy: "30000", estimated_fee_micro_ccd: fee.toString() }));

  const mcp = new ConcordiumMcpClient({ endpoint: `${mcpBase.replace(/\/$/, "")}/mcp` });

  console.log("\n=== G1.4 IDEMPOTENCY: agents_by_owner ===");
  try {
    const owned = await mcp.callReadTool<unknown>("agents_by_owner", {
      network: CONCORDIUM_NETWORK,
      owner_account: account,
      limit: 500,
    });
    console.log(json(owned));
    const agents = Array.isArray(owned) ? owned : [];
    for (const agent of agents) {
      const record = agent as { token_id?: string | number; token_address?: string };
      if (record.token_id !== undefined) {
        console.log(`\n--- agent_of(${record.token_id}) ---`);
        console.log(
          json(
            await mcp.callReadTool("agent_of", {
              network: CONCORDIUM_NETWORK,
              token_id: record.token_id,
            }),
          ),
        );
      }
    }
  } catch (error) {
    console.log(`agents_by_owner ERROR: ${error instanceof Error ? error.message : String(error)}`);
  }

  const publicKey = externalKeyForAgentA(agentPrivateKey);
  const externalKey = {
    namespace: CIS8_EXTERNAL_NAMESPACE,
    key_type: CIS8_KEY_TYPE,
    public_key_hex: publicKey.public_key_hex,
  };
  const cis8Ref: ExternalReferenceCis8 = {
    contract_address: { index: 12801, subindex: 0 },
    kind: "Cis8",
    key: externalKey,
  };

  console.log("\n=== G1.5 EXACT BUILDERS (sign-ready payloads only; nothing submitted) ===");
  await tryBuilder("build_register (no optional fields)", () =>
    buildRegister(mcp, { sender: account }),
  );
  await tryBuilder("build_set_agent_uri (token_id 0)", () =>
    buildSetAgentUri(mcp, { sender: account, tokenId: 0 }),
  );
  await tryBuilder("build_set_agent_wallet (token_id 0, zero proof placeholder)", () =>
    buildSetAgentWallet(mcp, {
      sender: account,
      tokenId: 0,
      newWallet: account,
      deadlineUnixMs: Date.now() + 300_000,
      signatureHex: "00".repeat(64),
    }),
  );
  await tryBuilder("build_register + Cis8 external_reference", () =>
    buildRegister(mcp, { sender: account, external_reference: cis8Ref }),
  );
  await tryBuilder("build_set_external_reference (Cis8)", () =>
    buildSetExternalReference(mcp, {
      sender: account,
      tokenId: 0,
      externalReference: cis8Ref,
    }),
  );

  const canonical = await buildCis8CanonicalBytes(mcp, {
    concordiumAccount: account,
    externalPublicKeyHex: publicKey.public_key_hex,
  });
  console.log("\n--- build_cis8_canonical_bytes ---");
  console.log(
    json({
      contract_address: canonical.contract_address,
      genesis_hash: canonical.genesis_hash,
      byte_length: canonical.byte_length,
      prefix_utf8: canonical.prefix_utf8,
      external_key: externalKey,
      proof_scheme: CIS8_PROOF_SCHEME,
    }),
  );
  await tryBuilder("build_cis8_register (zero proof placeholder)", () =>
    buildCis8RegisterExternalKey(mcp, {
      sender: account,
      externalKey,
      proof: { scheme: CIS8_PROOF_SCHEME, signature_hex: "00".repeat(65) },
    }),
  );

  console.log("\n=== G1.6 EXTERNAL_REFERENCE ATTACHMENT ===");
  console.log(
    json({
      cis8004_contract: { index: 12802, subindex: 0 },
      cis8_contract: { index: 12801, subindex: 0 },
      how:
        "CIS-8004 stores external_reference as an ExternalReference enum. For Cis8 it is " +
        "{contract_address: CIS-8 (12801,0), kind: 'Cis8', key: {namespace, key_type, public_key_hex}}. " +
        "It is attached at register via build_register.external_reference, or afterwards via " +
        "build_set_external_reference (receive CIS-8004.setExternalReference). " +
        "The MCP description warns that the Cis10 variant currently rejects on live DevNet/TestNet.",
      lookup_tool: "agent_by_external_reference",
    }),
  );

  const tools = readTools();
  console.log("\n=== G1.7 EXACT SCHEMAS FROM specs/concordium-tools.json ===");
  for (const name of [
    "build_register",
    "build_set_agent_uri",
    "build_set_agent_wallet",
    "build_cis8_canonical_bytes",
    "build_cis8_register",
  ]) {
    printToolSchema(tools, name);
  }

  console.log("\n=== G0/G1 RESULT: PASS (read-only; no transaction broadcast) ===");
  void signingKey;
}

main().catch((error) => {
  console.error("\n=== G0/G1 RESULT: FAIL ===");
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
