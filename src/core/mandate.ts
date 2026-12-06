import {
  recoverTypedDataAddress,
  type Address,
  type Hex,
} from "viem";
import type { LocalAccount } from "viem/accounts";
import {
  CHAIN_ID,
  MANDATE_DOMAIN_NAME,
  MANDATE_DOMAIN_VERSION,
} from "../config.js";
import {
  MandateSchema,
  type Mandate,
  type ReasonCode,
} from "../types.js";

/** EIP-712 types for the owner-signed mandate. Field order is part of the hash. */
export const MANDATE_TYPES = {
  Mandate: [
    { name: "owner", type: "address" },
    { name: "agent", type: "address" },
    { name: "tokenIn", type: "address" },
    { name: "tokenOut", type: "address" },
    { name: "maxAmountIn", type: "uint256" },
    { name: "minAmountOut", type: "uint256" },
    { name: "allowedRouter", type: "address" },
    { name: "recipient", type: "address" },
    { name: "deadline", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export const MANDATE_PRIMARY_TYPE = "Mandate" as const;

export function mandateDomain(chainId: number = CHAIN_ID) {
  return {
    name: MANDATE_DOMAIN_NAME,
    version: MANDATE_DOMAIN_VERSION,
    chainId,
  } as const;
}

/** Validate and build a mandate. Amounts must already be bigint base units. */
export function buildMandate(input: Mandate): Mandate {
  return MandateSchema.parse(input);
}

/** Sign a mandate with the owner's local account. */
export async function signMandate(
  ownerAccount: LocalAccount,
  mandate: Mandate,
): Promise<Hex> {
  const parsed = MandateSchema.parse(mandate);
  return ownerAccount.signTypedData({
    domain: mandateDomain(),
    types: MANDATE_TYPES,
    primaryType: MANDATE_PRIMARY_TYPE,
    message: parsed,
  });
}

/** Recover the address that signed a mandate. */
export async function recoverMandateOwner(
  mandate: Mandate,
  signature: Hex,
): Promise<Address> {
  return recoverTypedDataAddress({
    domain: mandateDomain(),
    types: MANDATE_TYPES,
    primaryType: MANDATE_PRIMARY_TYPE,
    message: mandate,
    signature,
  });
}

export type MandateValidation =
  | { ok: true; owner: Address }
  | { ok: false; code: ReasonCode; details: string };

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Verify signature, agent binding, and expiry. Fails closed.
 *
 * `expectedAgent` is the agent attempting to act; when omitted only the
 * signature and expiry are checked.
 */
export async function validateMandate(
  mandate: Mandate,
  signature: Hex,
  now: bigint | number,
  expectedAgent?: Address,
): Promise<MandateValidation> {
  const nowSeconds =
    typeof now === "bigint" ? now : BigInt(Math.floor(now));

  let recovered: Address;
  try {
    recovered = await recoverMandateOwner(mandate, signature);
  } catch (error) {
    return {
      ok: false,
      code: "MANDATE_BAD_SIGNATURE",
      details: `signature recovery failed: ${(error as Error).message}`,
    };
  }

  if (!sameAddress(recovered, mandate.owner)) {
    return {
      ok: false,
      code: "MANDATE_BAD_SIGNATURE",
      details: `recovered ${recovered}, expected owner ${mandate.owner}`,
    };
  }

  if (expectedAgent !== undefined && !sameAddress(mandate.agent, expectedAgent)) {
    return {
      ok: false,
      code: "MANDATE_AGENT_MISMATCH",
      details: `mandate agent ${mandate.agent} != acting agent ${expectedAgent}`,
    };
  }

  if (nowSeconds >= mandate.deadline) {
    return {
      ok: false,
      code: "MANDATE_EXPIRED",
      details: `now ${nowSeconds} >= mandate deadline ${mandate.deadline}`,
    };
  }

  return { ok: true, owner: recovered };
}
