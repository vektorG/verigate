import type { Address, Hex } from "viem";

/**
 * ERC-7930 Interoperable Address (Version 1, EVM profile).
 *
 * Source: https://eips.ethereum.org/EIPS/eip-7930 (retrieved 2026-12-03)
 * Format: version(2) | chainType(2) | chainRefLen(1) | chainRef(n) | addrLen(1) | addr(n)
 * EVM ChainType is 0x0000 and the chain reference is the minimal big-endian
 * CAIP-350 EVM chain id.
 */

export const ERC7930_VERSION = 1 as const;
export const EVM_CHAIN_TYPE = 0 as const;

export interface InteroperableAddressInput {
  chainId: bigint | number | string;
  /** Omit or pass null for a Chain Identifier (native asset, addrLen 0). */
  address?: Address | Hex | null;
}

export interface DecodedInteroperableAddress {
  version: number;
  chainType: number;
  /** Raw chain reference bytes, e.g. 0xaa36a7 for Sepolia. */
  chainReference: Hex;
  chainId: bigint;
  /** null for a Chain Identifier (addrLen 0). */
  address: Address | null;
  /** Number of bytes consumed from the input. */
  byteLength: number;
}

function toChainId(value: bigint | number | string): bigint {
  if (typeof value === "bigint") {
    if (value < 0n) throw new Error("chainId must be non-negative");
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("chainId must be a non-negative safe integer");
    }
    return BigInt(value);
  }
  if (!/^(0|[1-9][0-9]*)$/.test(value)) {
    throw new Error("chainId string must be unsigned base-10 without leading zeros");
  }
  return BigInt(value);
}

function minimalChainReference(chainId: bigint): string {
  if (chainId === 0n) return "00";
  let hex = chainId.toString(16);
  if (hex.length % 2 !== 0) hex = `0${hex}`;
  return hex;
}

function stripHex(value: string, label: string): string {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]*$/.test(value)) {
    throw new Error(`${label} must be a 0x-prefixed hex string`);
  }
  const body = value.slice(2);
  if (body.length % 2 !== 0) throw new Error(`${label} must have whole bytes`);
  return body.toLowerCase();
}

function byteHex(length: number): string {
  if (!Number.isInteger(length) || length < 0 || length > 255) {
    throw new Error("length must fit in one byte");
  }
  return length.toString(16).padStart(2, "0");
}

/** Two-byte (4 hex char) field, used for version and chain type. */
function wordHex(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error("value must fit in two bytes");
  }
  return value.toString(16).padStart(4, "0");
}

/** Encode a version-1 EVM Interoperable Address. */
export function encodeInteroperableAddress(
  input: InteroperableAddressInput,
): Hex {
  const chainId = toChainId(input.chainId);
  const chainRef = minimalChainReference(chainId);

  let addr = "";
  if (input.address !== undefined && input.address !== null) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(input.address)) {
      throw new Error("EVM address must be exactly 20 bytes");
    }
    addr = input.address.slice(2).toLowerCase();
  }

  if (chainRef.length === 0 && addr.length === 0) {
    throw new Error("chain reference and address cannot both be empty");
  }

  return `0x${wordHex(ERC7930_VERSION)}${wordHex(EVM_CHAIN_TYPE)}${byteHex(chainRef.length / 2)}${chainRef}${byteHex(addr.length / 2)}${addr}` as Hex;
}

function parseAt(
  body: string,
  startChar: number,
): DecodedInteroperableAddress {
  const remaining = body.length - startChar;
  if (remaining < 8) throw new Error("Interoperable Address is truncated");

  let pos = startChar;
  const version = Number.parseInt(body.slice(pos, pos + 4), 16);
  pos += 4;
  const chainType = Number.parseInt(body.slice(pos, pos + 4), 16);
  pos += 4;

  const chainRefLen = Number.parseInt(body.slice(pos, pos + 2), 16);
  pos += 2;
  if (pos + chainRefLen * 2 > body.length) {
    throw new Error("chain reference is truncated");
  }
  const chainRef = body.slice(pos, pos + chainRefLen * 2);
  pos += chainRefLen * 2;

  const addrLen = Number.parseInt(body.slice(pos, pos + 2), 16);
  pos += 2;
  if (pos + addrLen * 2 > body.length) {
    throw new Error("address is truncated");
  }
  const addr = body.slice(pos, pos + addrLen * 2);
  pos += addrLen * 2;

  if (version !== ERC7930_VERSION) {
    throw new Error(`unsupported Interoperable Address version ${version}`);
  }
  if (chainType !== EVM_CHAIN_TYPE) {
    throw new Error(`unsupported chain type ${chainType} (expected EVM 0x0000)`);
  }
  if (addrLen !== 0 && addrLen !== 20) {
    throw new Error(`invalid EVM address length ${addrLen}`);
  }
  if (chainRefLen === 0 && addrLen === 0) {
    throw new Error("chain reference and address cannot both be empty");
  }

  return {
    version,
    chainType,
    chainReference: `0x${chainRef}` as Hex,
    chainId: chainRef === "" ? 0n : BigInt(`0x${chainRef}`),
    address: addrLen === 0 ? null : (`0x${addr}` as Address),
    byteLength: (pos - startChar) / 2,
  };
}

/** Decode exactly one Interoperable Address; trailing bytes are rejected. */
export function decodeInteroperableAddress(
  encoded: Hex,
): DecodedInteroperableAddress {
  const body = stripHex(encoded, "encoded");
  const decoded = parseAt(body, 0);
  if (decoded.byteLength * 2 !== body.length) {
    throw new Error("trailing bytes after Interoperable Address");
  }
  return decoded;
}

/** Decode a concatenation of Interoperable Addresses, as used by ENSIP-31. */
export function decodeInteroperableAddresses(
  encoded: Hex,
): DecodedInteroperableAddress[] {
  const body = stripHex(encoded, "encoded");
  const out: DecodedInteroperableAddress[] = [];
  let offsetBytes = 0;
  while (offsetBytes < body.length / 2) {
    const decoded = parseAt(body, offsetBytes * 2);
    out.push(decoded);
    offsetBytes += decoded.byteLength;
  }
  return out;
}

/** Concatenate Interoperable Addresses with no separators (ENSIP-31). */
export function concatInteroperableAddresses(
  entries: readonly Hex[],
): Hex {
  let out = "";
  for (const entry of entries) {
    decodeInteroperableAddress(entry);
    out += entry.slice(2).toLowerCase();
  }
  return `0x${out}` as Hex;
}
