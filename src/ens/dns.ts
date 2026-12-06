import { toHex, type Hex } from "viem";
import {
  labelhash as viemLabelhash,
  namehash as viemNamehash,
  normalize,
  packetToBytes,
} from "viem/ens";

/**
 * DNS-encode a name for ENSv2 resolver setters.
 *
 * R2: Permissioned Resolver setters take DNS-encoded bytes; only the ENSIP-28
 * Consent struct uses namehash.
 */
export function dnsEncode(name: string): Hex {
  return toHex(packetToBytes(normalize(name)));
}

/** EIP-137 namehash of a normalised name. */
export function namehash(name: string): Hex {
  return viemNamehash(normalize(name));
}

/** keccak256 of a single label (bytes of the label, no dot). */
export function labelhash(label: string): Hex {
  return viemLabelhash(label);
}

/** The registrable label for a `.eth` name, e.g. "mfleet-alpha" from "mfleet-alpha.eth". */
export function ethLabel(name: string): string {
  const normalized = normalize(name);
  const suffix = ".eth";
  if (!normalized.endsWith(suffix)) {
    throw new Error(`not a .eth name: ${name}`);
  }
  return normalized.slice(0, -suffix.length);
}
