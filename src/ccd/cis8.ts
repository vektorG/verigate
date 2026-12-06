import { hexToBytes, type Hex } from "viem";
import { privateKeyToAccount, signMessage } from "viem/accounts";

import { CONCORDIUM_NETWORK, normaliseHex } from "./config.js";
import type { ConcordiumMcpClient } from "./mcp.js";

export const CIS8_EXTERNAL_NAMESPACE = "eip155:11155111";
export const CIS8_KEY_TYPE = "secp256k1-uncompressed";
export const CIS8_PROOF_SCHEME = "ethereum-personal-sign";

export interface ExternalKey {
  namespace: string;
  key_type: string;
  public_key_hex: string;
}

export interface CanonicalBytesResult {
  network: string;
  byte_length: number;
  bytes_hex: string;
  contract_address: { index: number; subindex: number };
  genesis_hash: string;
  prefix_utf8: string;
  next_step: string;
}

export interface Cis8RegisterResult {
  network: string;
  contract_address: { index: number; subindex: number };
  receive_name: string;
  parameter_json: unknown;
  parameter_hex: string;
  suggested_energy: number;
  sender: string;
}

/** AGENT_A's 65-byte raw uncompressed secp256k1 public key, without 0x. */
export function getAgentAPublicKey(privateKeyHex: string): string {
  const key = normaliseHex(privateKeyHex);
  if (!/^[0-9a-f]{64}$/.test(key)) {
    throw new Error("AGENT_PRIVATE_KEY must be a 32-byte hex secp256k1 key");
  }
  const publicKey = normaliseHex(privateKeyToAccount(`0x${key}` as Hex).publicKey);
  if (publicKey.length !== 130 || !publicKey.startsWith("04")) {
    throw new Error(
      "AGENT_A public key must be 65-byte uncompressed secp256k1 hex: 130 chars starting 04",
    );
  }
  return publicKey;
}

export function externalKeyForAgentA(privateKeyHex: string): ExternalKey {
  return {
    namespace: CIS8_EXTERNAL_NAMESPACE,
    key_type: CIS8_KEY_TYPE,
    public_key_hex: getAgentAPublicKey(privateKeyHex),
  };
}

export async function buildCis8CanonicalBytes(
  client: ConcordiumMcpClient,
  args: {
    concordiumAccount: string;
    externalNamespace?: string;
    externalKeyNamespace?: string;
    externalKeyType?: string;
    externalPublicKeyHex: string;
    proofScheme?: string;
  },
): Promise<CanonicalBytesResult> {
  return client.callBuildTool<CanonicalBytesResult>("build_cis8_canonical_bytes", {
    network: CONCORDIUM_NETWORK,
    concordium_account: args.concordiumAccount,
    external_namespace: args.externalNamespace ?? CIS8_EXTERNAL_NAMESPACE,
    external_key_namespace: args.externalKeyNamespace ?? CIS8_EXTERNAL_NAMESPACE,
    external_key_type: args.externalKeyType ?? CIS8_KEY_TYPE,
    external_public_key_hex: normaliseHex(args.externalPublicKeyHex),
    proof_scheme: args.proofScheme ?? CIS8_PROOF_SCHEME,
  });
}

/** Ethereum personal-sign over the exact canonical bytes; returns no 0x prefix. */
export async function signCanonicalBytes(
  canonicalHex: string,
  privateKeyHex: string,
): Promise<string> {
  const signature = await signMessage({
    message: { raw: hexToBytes(`0x${normaliseHex(canonicalHex)}` as Hex) },
    privateKey: `0x${normaliseHex(privateKeyHex)}` as Hex,
  });
  return normaliseHex(signature);
}

export async function buildCis8Register(
  client: ConcordiumMcpClient,
  args: {
    sender: string;
    externalKey: ExternalKey;
    signatureHex: string;
    metadata?: Array<{ key: string; value: string }> | null;
  },
): Promise<Cis8RegisterResult> {
  return client.callBuildTool<Cis8RegisterResult>("build_cis8_register", {
    network: CONCORDIUM_NETWORK,
    sender: args.sender,
    external_key: args.externalKey,
    proof: {
      scheme: CIS8_PROOF_SCHEME,
      signature_hex: normaliseHex(args.signatureHex),
    },
    ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
  });
}
