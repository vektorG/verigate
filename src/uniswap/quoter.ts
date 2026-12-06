import {
  decodeFunctionResult,
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { QUOTER_V2 } from "../config.js";

/**
 * QuoterV2 `quoteExactInputSingle` via `eth_call` (R10-style read-only probe).
 *
 * Source ABI: Uniswap v3-periphery `IQuoterV2`, deployed at QUOTER_V2 on
 * Sepolia. This function is non-view but is only ever invoked through
 * `eth_call`; it reverts internally to return the quote.
 */
export const QUOTER_V2_ABI = parseAbi([
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

export interface QuoterClient {
  call(args: {
    to: Address;
    data: Hex;
  }): Promise<{ data?: Hex | undefined }>;
}

export interface QuoterV2Result {
  amountOut: bigint;
  sqrtPriceX96After: bigint;
  initializedTicksCrossed: number;
  gasEstimate: bigint;
  poolFee: number;
}

export interface QuoteExactInputSingleParams {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  fee: number;
  sqrtPriceLimitX96?: bigint;
}

export class QuoterError extends Error {
  constructor(
    message: string,
    readonly revertData?: Hex,
  ) {
    super(message);
    this.name = "QuoterError";
  }
}

function revertDataOf(error: unknown): Hex | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = (error as { data?: unknown }).data;
  if (typeof candidate === "string" && /^0x[0-9a-fA-F]*$/.test(candidate)) {
    return candidate as Hex;
  }
  const cause = (error as { cause?: unknown }).cause;
  return revertDataOf(cause);
}

/** Encode the QuoterV2 call exactly as it will be eth_call'ed. */
export function encodeQuoteExactInputSingle(
  params: QuoteExactInputSingleParams,
): Hex {
  return encodeFunctionData({
    abi: QUOTER_V2_ABI,
    functionName: "quoteExactInputSingle",
    args: [
      {
        tokenIn: params.tokenIn,
        tokenOut: params.tokenOut,
        amountIn: params.amountIn,
        fee: params.fee,
        sqrtPriceLimitX96: params.sqrtPriceLimitX96 ?? 0n,
      },
    ],
  });
}

/** Decode a raw QuoterV2 return payload (used by the unit test and caller). */
export function decodeQuoteExactInputSingle(data: Hex): QuoterV2Result {
  const decoded = decodeFunctionResult({
    abi: QUOTER_V2_ABI,
    functionName: "quoteExactInputSingle",
    data,
  });
  return {
    amountOut: decoded[0],
    sqrtPriceX96After: decoded[1],
    initializedTicksCrossed: Number(decoded[2]),
    gasEstimate: decoded[3],
    poolFee: 0,
  };
}

/** Execute the quote through `eth_call` (no transaction is broadcast). */
export async function quoteExactInputSingle(
  client: QuoterClient,
  params: QuoteExactInputSingleParams,
): Promise<QuoterV2Result> {
  const data = encodeQuoteExactInputSingle(params);
  let result: { data?: Hex | undefined };
  try {
    result = await client.call({ to: QUOTER_V2, data });
  } catch (error) {
    throw new QuoterError(
      `QuoterV2 quoteExactInputSingle reverted (fee ${params.fee})`,
      revertDataOf(error),
    );
  }
  if (result.data === undefined) {
    throw new QuoterError("QuoterV2 quoteExactInputSingle returned no data");
  }
  try {
    const decoded = decodeQuoteExactInputSingle(result.data);
    return { ...decoded, poolFee: params.fee };
  } catch (error) {
    throw new QuoterError(
      `QuoterV2 quoteExactInputSingle returned undecodable data: ${
        error instanceof Error ? error.message : String(error)
      }`,
      result.data,
    );
  }
}

/** Basis-point divergence between two output amounts. */
export function divergenceBps(a: bigint, b: bigint): bigint {
  const diff = a >= b ? a - b : b - a;
  const denominator = a >= b ? a : b;
  if (denominator === 0n) return diff === 0n ? 0n : 10_000n;
  return (diff * 10_000n) / denominator;
}
