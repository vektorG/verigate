import {
  keccak256,
  recoverTypedDataAddress,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import type { LocalAccount } from "viem/accounts";
import { ENS_CHAIN_ID } from "./addresses.js";

/**
 * ENSIP-28 "ENS Name Owned Accounts" consent message.
 *
 * Source: https://docs.ens.domains/ensip/28 (retrieved 2026-12-03)
 * Domain: { name: "ENS Name Owned Accounts", version: "1", chainId: 11155111 }
 * Struct: Consent { bytes32 node; uint256 accountChainId; address account; uint256 expiresAt; }
 * `node` is the NAMEHASH of the ENS name (the only place in TASK #1 that uses
 * namehash; resolver setters use DNS bytes).
 */

export const CONSENT_DOMAIN_NAME = "ENS Name Owned Accounts" as const;
export const CONSENT_DOMAIN_VERSION = "1" as const;
export const CONSENT_PRIMARY_TYPE = "Consent" as const;

export const CONSENT_TYPES = {
  Consent: [
    { name: "node", type: "bytes32" },
    { name: "accountChainId", type: "uint256" },
    { name: "account", type: "address" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

/** Documented type hash: 0x8dff32c1...a94d. */
export const CONSENT_TYPEHASH = keccak256(
  stringToHex(
    "Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)",
  ),
);

export interface Consent {
  node: Hex;
  accountChainId: bigint;
  account: Address;
  expiresAt: bigint;
}

export function consentDomain(chainId: number = ENS_CHAIN_ID) {
  return {
    name: CONSENT_DOMAIN_NAME,
    version: CONSENT_DOMAIN_VERSION,
    chainId,
  } as const;
}

export function buildConsent(input: Consent): Consent {
  if (!/^0x[0-9a-fA-F]{64}$/.test(input.node)) {
    throw new Error("Consent.node must be a 32-byte namehash");
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(input.account)) {
    throw new Error("Consent.account must be a 20-byte EVM address");
  }
  if (input.accountChainId < 0n) {
    throw new Error("Consent.accountChainId must be non-negative");
  }
  if (input.expiresAt < 0n) {
    throw new Error("Consent.expiresAt must be non-negative");
  }
  return {
    node: input.node,
    accountChainId: input.accountChainId,
    account: input.account,
    expiresAt: input.expiresAt,
  };
}

export function consentTypedData(consent: Consent) {
  return {
    domain: consentDomain(),
    types: CONSENT_TYPES,
    primaryType: CONSENT_PRIMARY_TYPE,
    message: buildConsent(consent),
  } as const;
}

/** Sign with the account that is consenting (the agent's own key, not the owner's). */
export async function signConsent(
  account: LocalAccount,
  consent: Consent,
): Promise<Hex> {
  return account.signTypedData(consentTypedData(consent));
}

/** Recover the account that signed a Consent message. */
export async function recoverConsentSigner(
  consent: Consent,
  signature: Hex,
): Promise<Address> {
  const typed = consentTypedData(consent);
  return recoverTypedDataAddress({
    domain: typed.domain,
    types: typed.types,
    primaryType: typed.primaryType,
    message: typed.message,
    signature,
  });
}
