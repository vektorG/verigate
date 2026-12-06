import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import { PERMIT2 } from "../config.js";

/**
 * Permit2 approval helpers (Stage B, not broadcast in Stage A).
 *
 * The Trading API `/v1/quote` response exposes two equivalent Permit2 modes:
 * - `permitData` (a `PermitSingle` EIP-712 message to sign), or
 * - `permitTransaction` (a ready-made Permit2 `approve` transaction) when
 *   `generatePermitAsTransaction: true`.
 *
 * Regardless of mode, the ERC-20 -> Permit2 allowance is a separate transaction
 * owned by the swapper. These helpers encode both layers:
 *   1. `USDC.approve(Permit2, amount)`
 *   2. `Permit2.approve(token, spender, amount, expiration)`
 */

export const PERMIT2_ABI = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);

export const ERC20_APPROVE_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
]);

/** uint160 maximum, as used by Permit2 for unlimited allowances. */
export const PERMIT2_MAX_UINT160 = (1n << 160n) - 1n;
/** uint48 maximum expiration used for a non-expiring Permit2 allowance. */
export const PERMIT2_MAX_UINT48 = (1n << 48n) - 1n;

export interface Permit2Approval {
  token: Address;
  spender: Address;
  amount: bigint;
  expiration: bigint;
}

export function encodeErc20Approve(spender: Address, amount: bigint): Hex {
  if (amount < 0n) throw new Error("ERC-20 approve amount must be non-negative");
  return encodeFunctionData({
    abi: ERC20_APPROVE_ABI,
    functionName: "approve",
    args: [spender, amount],
  });
}

export function encodePermit2Approve(input: Permit2Approval): Hex {
  if (input.amount < 0n || input.amount > PERMIT2_MAX_UINT160) {
    throw new Error("Permit2 amount must fit uint160");
  }
  if (input.expiration < 0n || input.expiration > PERMIT2_MAX_UINT48) {
    throw new Error("Permit2 expiration must fit uint48");
  }
  return encodeFunctionData({
    abi: PERMIT2_ABI,
    functionName: "approve",
    args: [
      input.token,
      input.spender,
      input.amount,
      Number(input.expiration),
    ],
  });
}

/**
 * Validate that an API-supplied approval transaction spends the expected token
 * through Permit2 and grants the expected Universal Router spender. The API's
 * `permitTransaction` is a Permit2 `approve` call (selector `0x87517c45`), not
 * an ERC-20 approval.
 */
export function assertPermit2ApprovalTransaction(input: {
  to: Address;
  data: Hex;
  expectedToken: Address;
  expectedSpender: Address;
  expectedAmount?: bigint;
  expectedExpiration?: bigint;
}): void {
  if (input.to.toLowerCase() !== PERMIT2.toLowerCase()) {
    throw new Error(
      `Permit2 approval target ${input.to} != canonical Permit2 ${PERMIT2}`,
    );
  }
  if (!input.data.toLowerCase().startsWith("0x87517c45")) {
    throw new Error("Permit2 approval data is not approve(token,spender,amount,expiration)");
  }
  const body = input.data.slice(10);
  const word = (index: number): string =>
    body.slice(index * 64, (index + 1) * 64);
  const token = `0x${word(0).slice(24)}` as Address;
  const spender = `0x${word(1).slice(24)}` as Address;
  const amount = BigInt(`0x${word(2)}`);
  const expiration = BigInt(`0x${word(3)}`);

  if (token.toLowerCase() !== input.expectedToken.toLowerCase()) {
    throw new Error(`Permit2 approval token ${token} != ${input.expectedToken}`);
  }
  if (spender.toLowerCase() !== input.expectedSpender.toLowerCase()) {
    throw new Error(
      `Permit2 approval spender ${spender} != ${input.expectedSpender}`,
    );
  }
  if (input.expectedAmount !== undefined && amount !== input.expectedAmount) {
    throw new Error(`Permit2 approval amount ${amount} != ${input.expectedAmount}`);
  }
  if (
    input.expectedExpiration !== undefined &&
    expiration !== input.expectedExpiration
  ) {
    throw new Error(
      `Permit2 approval expiration ${expiration} != ${input.expectedExpiration}`,
    );
  }
}

export interface PermitSingleMessage {
  details: {
    token: Address;
    amount: bigint;
    expiration: bigint;
    nonce: bigint;
  };
  spender: Address;
  sigDeadline: bigint;
}

/** Parse the API `permitData.values` object into bigint-safe fields. */
export function parsePermitSingle(
  values: Record<string, unknown>,
): PermitSingleMessage {
  const details = values.details;
  if (typeof details !== "object" || details === null) {
    throw new Error("permitData.values.details is missing");
  }
  const d = details as Record<string, unknown>;
  const asBigInt = (value: unknown, field: string): bigint => {
    if (typeof value === "string" && /^[0-9]+$/.test(value)) return BigInt(value);
    if (typeof value === "bigint") return value;
    if (typeof value === "number" && Number.isSafeInteger(value)) {
      return BigInt(value);
    }
    throw new Error(`permitData.values.${field} is not an integer`);
  };
  if (typeof d.token !== "string") throw new Error("permitData token missing");
  if (typeof values.spender !== "string") throw new Error("permitData spender missing");
  return {
    details: {
      token: d.token as Address,
      amount: asBigInt(d.amount, "details.amount"),
      expiration: asBigInt(d.expiration, "details.expiration"),
      nonce: asBigInt(d.nonce, "details.nonce"),
    },
    spender: values.spender as Address,
    sigDeadline: asBigInt(values.sigDeadline, "sigDeadline"),
  };
}
