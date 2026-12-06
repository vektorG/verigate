import {
  CIS8004_CONTRACT,
  CIS8004_REGISTER_RECEIVE,
  CIS8004_REVOKE_RECEIVE,
  CIS8004_SET_AGENT_URI_RECEIVE,
  CIS8004_SET_AGENT_WALLET_RECEIVE,
  CIS8004_SET_EXTERNAL_REFERENCE_RECEIVE,
  CIS8004_SET_METADATA_RECEIVE,
  CIS8_CONTRACT,
  CIS8_REGISTER_EXTERNAL_KEY_RECEIVE,
  CIS8_REVOKE_RECEIVE,
  CONCORDIUM_NETWORK,
} from "./config.js";
import type { ConcordiumMcpClient } from "./mcp.js";

export interface ContractRef {
  index: number;
  subindex: number;
}

export interface ExternalReferenceCis8 {
  contract_address: ContractRef;
  kind: "Cis8";
  key: {
    namespace: string;
    key_type: string;
    public_key_hex: string;
  };
}

export interface ExternalReferenceCis10 {
  contract_address: ContractRef;
  kind: "Cis10";
  id: {
    namespace: string;
    identifier_type: string;
    identifier_hex?: string;
    identifier_text?: string;
  };
}

export type ExternalReference = ExternalReferenceCis8 | ExternalReferenceCis10;

export interface BuiltPayload {
  network: string;
  contract_address: ContractRef;
  receive_name: string;
  parameter_json: unknown;
  parameter_hex: string;
  suggested_energy: number;
  sender: string;
  notes?: string[];
}

function assertCis8004(payload: BuiltPayload, receiveName: string): BuiltPayload {
  if (
    payload.contract_address.index !== CIS8004_CONTRACT.index ||
    payload.contract_address.subindex !== CIS8004_CONTRACT.subindex
  ) {
    throw new Error(
      `unexpected CIS-8004 contract ${payload.contract_address.index},${payload.contract_address.subindex}`,
    );
  }
  if (payload.receive_name !== receiveName) {
    throw new Error(`unexpected receive name ${payload.receive_name}; expected ${receiveName}`);
  }
  return payload;
}

function assertCis8(payload: BuiltPayload, receiveName: string): BuiltPayload {
  if (
    payload.contract_address.index !== CIS8_CONTRACT.index ||
    payload.contract_address.subindex !== CIS8_CONTRACT.subindex
  ) {
    throw new Error(
      `unexpected CIS-8 contract ${payload.contract_address.index},${payload.contract_address.subindex}`,
    );
  }
  if (payload.receive_name !== receiveName) {
    throw new Error(`unexpected receive name ${payload.receive_name}; expected ${receiveName}`);
  }
  return payload;
}

export interface BuildRegisterArgs {
  sender: string;
  agent_uri?: string | null;
  metadata_hash_hex?: string | null;
  external_reference?: ExternalReference | null;
  initial_metadata?: Array<{ key: string; value_hex: string }> | null;
}

export async function buildRegister(
  client: ConcordiumMcpClient,
  args: BuildRegisterArgs,
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_register", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    agent_uri: args.agent_uri ?? null,
    metadata_hash_hex: args.metadata_hash_hex ?? null,
    external_reference: args.external_reference ?? null,
    initial_metadata: args.initial_metadata ?? null,
  });
  return assertCis8004(payload, CIS8004_REGISTER_RECEIVE);
}

export async function buildSetAgentUri(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    tokenId: string | number;
    agent_uri?: string | null;
    metadata_hash_hex?: string | null;
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_set_agent_uri", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    token_id: args.tokenId,
    agent_uri: args.agent_uri ?? null,
    metadata_hash_hex: args.metadata_hash_hex ?? null,
  });
  return assertCis8004(payload, CIS8004_SET_AGENT_URI_RECEIVE);
}

export async function buildSetAgentWallet(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    tokenId: string | number;
    newWallet: string;
    deadlineUnixMs: number;
    signatureHex: string;
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_set_agent_wallet", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    token_id: args.tokenId,
    new_wallet: args.newWallet,
    deadline_unix_ms: args.deadlineUnixMs,
    signature_hex: args.signatureHex,
  });
  return assertCis8004(payload, CIS8004_SET_AGENT_WALLET_RECEIVE);
}

export async function buildSetMetadata(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    tokenId: string | number;
    key: string;
    valueHex: string;
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_set_metadata", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    token_id: args.tokenId,
    key: args.key,
    value_hex: args.valueHex,
  });
  return assertCis8004(payload, CIS8004_SET_METADATA_RECEIVE);
}

export async function buildRevoke(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    tokenId: string | number;
    reason?: string | null;
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_revoke", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    token_id: args.tokenId,
    reason: args.reason ?? null,
  });
  return assertCis8004(payload, CIS8004_REVOKE_RECEIVE);
}

export async function buildSetExternalReference(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    tokenId: string | number;
    externalReference: ExternalReference | null;
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_set_external_reference", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    token_id: args.tokenId,
    external_reference: args.externalReference,
  });
  return assertCis8004(payload, CIS8004_SET_EXTERNAL_REFERENCE_RECEIVE);
}

export async function buildCis8RegisterExternalKey(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    externalKey: { namespace: string; key_type: string; public_key_hex: string };
    proof: { scheme: string; signature_hex: string };
    metadata?: Array<{ key: string; value: string }> | null;
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_cis8_register", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    external_key: args.externalKey,
    proof: args.proof,
    ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
  });
  return assertCis8(payload, CIS8_REGISTER_EXTERNAL_KEY_RECEIVE);
}

export async function buildCis8Revoke(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    externalKey: { namespace: string; key_type: string; public_key_hex: string };
  },
): Promise<BuiltPayload> {
  const payload = await client.callBuildTool<BuiltPayload>("build_cis8_revoke", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    identifier: args.externalKey,
  });
  return assertCis8(payload, CIS8_REVOKE_RECEIVE);
}
