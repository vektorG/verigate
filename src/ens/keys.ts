import type { Address, Hex } from "viem";
import {
  concatInteroperableAddresses,
  decodeInteroperableAddress,
} from "./erc7930.js";

/**
 * ENSIP record-key builders.
 *
 * Sources (all retrieved 2026-12-03):
 * - ENSIP-25: https://docs.ens.domains/ensip/25
 * - ENSIP-26: https://docs.ens.domains/ensip/26
 * - ENSIP-28: https://docs.ens.domains/ensip/28
 * - ENSIP-31: https://docs.ens.domains/ensip/31
 */

export function agentContextKey(): string {
  return "agent-context";
}

export function agentEndpointKey(protocol: string): string {
  if (protocol.length === 0 || /[[\]]/.test(protocol)) {
    throw new Error("agent endpoint protocol must be non-empty and contain no brackets");
  }
  return `agent-endpoint[${protocol}]`;
}

function normalizeAgentId(agentId: string | number | bigint): string {
  if (typeof agentId === "bigint") {
    if (agentId < 0n) throw new Error("agentId must be non-negative");
    return agentId.toString(10);
  }
  if (typeof agentId === "number") {
    if (!Number.isSafeInteger(agentId) || agentId < 0) {
      throw new Error("agentId must be a non-negative safe integer");
    }
    return agentId.toString(10);
  }
  if (agentId.length === 0 || /[[\]]/.test(agentId)) {
    throw new Error("agentId must be non-empty and contain no brackets");
  }
  return agentId;
}

/**
 * ENSIP-25: `agent-registration[<erc7930 registry>][<agentId>]`.
 * The registry must be a full Interoperable Address (not a bare chain id).
 */
export function agentRegistrationKey(
  registryErc7930: Hex,
  agentId: string | number | bigint,
): string {
  const registry = decodeInteroperableAddress(registryErc7930);
  if (registry.address === null) {
    throw new Error("agent registry must include an address, not be a chain identifier");
  }
  return `agent-registration[${registryErc7930.toLowerCase()}][${normalizeAgentId(agentId)}]`;
}

function decimalChainId(chainId: bigint | number | string): string {
  if (typeof chainId === "bigint") {
    if (chainId < 0n) throw new Error("chainId must be non-negative");
    return chainId.toString(10);
  }
  if (typeof chainId === "number") {
    if (!Number.isSafeInteger(chainId) || chainId < 0) {
      throw new Error("chainId must be a non-negative safe integer");
    }
    return chainId.toString(10);
  }
  if (!/^(0|[1-9][0-9]*)$/.test(chainId)) {
    throw new Error("chainId must be unsigned base-10 without leading zeros");
  }
  return chainId;
}

/** ENSIP-28: `accounts[<chain-id>]` (base-10, no leading zeros). */
export function accountsKey(chainId: bigint | number | string): string {
  return `accounts[${decimalChainId(chainId)}]`;
}

/** ENSIP-28: `accounts[<chain-id>][<0x + lowercase account>]`. */
export function accountProofKey(
  chainId: bigint | number | string,
  account: Address | string,
): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(account)) {
    throw new Error("account must be a 20-byte EVM address");
  }
  return `accounts[${decimalChainId(chainId)}][${account.toLowerCase()}]`;
}

export function paymentPreferenceKey(): string {
  return "payment-preference";
}

/**
 * ENSIP-31: concatenated ERC-7930 entries, no separators, order preserved.
 * Entries may be token addresses or chain identifiers (native assets).
 */
export function paymentPreferenceValue(entries: readonly Hex[]): Hex {
  return concatInteroperableAddresses(entries);
}
