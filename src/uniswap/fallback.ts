import {
  decodeFunctionData,
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { SWAP_ROUTER02, V3_FEE_TIERS } from "../config.js";
import type { Mandate, ReasonCode } from "../types.js";

/**
 * R14 fallback: SwapRouter02 `exactInputSingle`.
 *
 * SwapRouter02's `ExactInputSingleParams` has no deadline field. A deadline is
 * supplied by wrapping the call in `multicall(uint256 deadline, bytes[])`;
 * the verifier checks that deadline explicitly. The fallback is only for the
 * case where the Trading API is unavailable and must pass the same recipient,
 * token, amount, fee-tier, and min-out checks as the Universal Router path.
 */
export const SWAP_ROUTER02_ABI = parseAbi([
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
  "function multicall(uint256 deadline, bytes[] data) payable returns (bytes[])",
]);

export interface ExactInputSingleParams {
  tokenIn: Address;
  tokenOut: Address;
  fee: number;
  recipient: Address;
  amountIn: bigint;
  amountOutMinimum: bigint;
  sqrtPriceLimitX96?: bigint;
}

export interface FallbackCheckContext {
  mandate: Mandate;
  /** Deadline encoded in the surrounding multicall, UNIX seconds. */
  deadline: bigint;
  now: bigint;
  allowedFeeTiers?: readonly number[];
}

export type FallbackVerdict =
  | { ok: true }
  | { ok: false; code: ReasonCode; details: string };

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function encodeExactInputSingle(params: ExactInputSingleParams): Hex {
  return encodeFunctionData({
    abi: SWAP_ROUTER02_ABI,
    functionName: "exactInputSingle",
    args: [
      {
        tokenIn: params.tokenIn,
        tokenOut: params.tokenOut,
        fee: params.fee,
        recipient: params.recipient,
        amountIn: params.amountIn,
        amountOutMinimum: params.amountOutMinimum,
        sqrtPriceLimitX96: params.sqrtPriceLimitX96 ?? 0n,
      },
    ],
  });
}

/** Wrap an exactInputSingle call in the deadline-bearing multicall. */
export function encodeFallbackMulticall(
  params: ExactInputSingleParams,
  deadline: bigint,
): Hex {
  return encodeFunctionData({
    abi: SWAP_ROUTER02_ABI,
    functionName: "multicall",
    args: [deadline, [encodeExactInputSingle(params)]],
  });
}

/** Decode the params from a direct exactInputSingle call. */
export function decodeExactInputSingle(data: Hex): ExactInputSingleParams {
  const decoded = decodeFunctionData({ abi: SWAP_ROUTER02_ABI, data });
  if (decoded.functionName !== "exactInputSingle") {
    throw new Error(`expected exactInputSingle, got ${decoded.functionName}`);
  }
  const params = decoded.args[0] as {
    tokenIn: Address;
    tokenOut: Address;
    fee: number;
    recipient: Address;
    amountIn: bigint;
    amountOutMinimum: bigint;
    sqrtPriceLimitX96: bigint;
  };
  return { ...params };
}

/**
 * Verify a fallback payload against the mandate. `deadline` is the multicall
 * deadline; the caller must also ensure the target is `SWAP_ROUTER02`.
 */
export function verifyExactInputSingle(
  params: ExactInputSingleParams,
  context: FallbackCheckContext,
): FallbackVerdict {
  const { mandate } = context;
  const allowedFeeTiers = context.allowedFeeTiers ?? V3_FEE_TIERS;

  if (!sameAddress(params.tokenIn, mandate.tokenIn)) {
    return {
      ok: false,
      code: "UNALLOWED_TOKEN",
      details: `fallback tokenIn ${params.tokenIn} != mandate ${mandate.tokenIn}`,
    };
  }
  if (!sameAddress(params.tokenOut, mandate.tokenOut)) {
    return {
      ok: false,
      code: "UNALLOWED_TOKEN",
      details: `fallback tokenOut ${params.tokenOut} != mandate ${mandate.tokenOut}`,
    };
  }
  if (!sameAddress(params.recipient, mandate.recipient)) {
    return {
      ok: false,
      code: "UNALLOWED_RECIPIENT",
      details: `fallback recipient ${params.recipient} != mandate ${mandate.recipient}`,
    };
  }
  if (!allowedFeeTiers.includes(params.fee)) {
    return {
      ok: false,
      code: "UNALLOWED_FEE_TIER",
      details: `fallback fee ${params.fee} not in allowlist [${allowedFeeTiers.join(", ")}]`,
    };
  }
  if (params.amountIn > mandate.maxAmountIn) {
    return {
      ok: false,
      code: "EXCEEDS_MAX_IN",
      details: `fallback amountIn ${params.amountIn} > mandate maxAmountIn ${mandate.maxAmountIn}`,
    };
  }
  if (params.amountOutMinimum < mandate.minAmountOut) {
    return {
      ok: false,
      code: "BELOW_MIN_OUT",
      details: `fallback amountOutMinimum ${params.amountOutMinimum} < mandate minAmountOut ${mandate.minAmountOut}`,
    };
  }
  if (context.deadline > mandate.deadline) {
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      details: `fallback deadline ${context.deadline} > mandate deadline ${mandate.deadline}`,
    };
  }
  if (context.deadline <= context.now) {
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      details: `fallback deadline ${context.deadline} <= now ${context.now}`,
    };
  }
  if (params.sqrtPriceLimitX96 !== undefined && params.sqrtPriceLimitX96 !== 0n) {
    return {
      ok: false,
      code: "UNALLOWED_COMMAND",
      details: "fallback sqrtPriceLimitX96 must be 0 (no artificial price limit)",
    };
  }

  return { ok: true };
}

export { SWAP_ROUTER02 };
