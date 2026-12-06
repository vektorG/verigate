import { describe, expect, it } from "vitest";
import { decodeFunctionData, type Address, type Hex } from "viem";
import {
  SWAP_ROUTER02_ABI,
  decodeExactInputSingle,
  encodeFallbackMulticall,
  encodeExactInputSingle,
  verifyExactInputSingle,
  type ExactInputSingleParams,
} from "../../src/uniswap/fallback.js";
import { SWAP_ROUTER02, USDC, WETH } from "../../src/config.js";
import {
  DEADLINE,
  MAX_AMOUNT_IN,
  MIN_AMOUNT_OUT,
  NOW,
  RECIPIENT,
  buildTestMandate,
} from "../helpers/fixtures.js";

function params(
  overrides: Partial<ExactInputSingleParams> = {},
): ExactInputSingleParams {
  return {
    tokenIn: WETH as Address,
    tokenOut: USDC as Address,
    fee: 3000,
    recipient: RECIPIENT,
    amountIn: MAX_AMOUNT_IN,
    amountOutMinimum: MIN_AMOUNT_OUT,
    sqrtPriceLimitX96: 0n,
    ...overrides,
  };
}

function verdict(overrides: Partial<ExactInputSingleParams> = {}, deadline = DEADLINE) {
  return verifyExactInputSingle(params(overrides), {
    mandate: buildTestMandate(),
    deadline,
    now: NOW,
  });
}

describe("SwapRouter02 fallback", () => {
  it("round-trips exactInputSingle encoding", () => {
    const data = encodeExactInputSingle(params());
    const decoded = decodeExactInputSingle(data);
    expect(decoded.tokenIn.toLowerCase()).toBe(WETH.toLowerCase());
    expect(decoded.tokenOut.toLowerCase()).toBe(USDC.toLowerCase());
    expect(decoded.fee).toBe(3000);
    expect(decoded.recipient.toLowerCase()).toBe(RECIPIENT.toLowerCase());
    expect(decoded.amountIn).toBe(MAX_AMOUNT_IN);
    expect(decoded.amountOutMinimum).toBe(MIN_AMOUNT_OUT);
  });

  it("wraps the swap in a deadline multicall", () => {
    const data = encodeFallbackMulticall(params(), DEADLINE);
    const decoded = decodeFunctionData({ abi: SWAP_ROUTER02_ABI, data });
    expect(decoded.functionName).toBe("multicall");
    expect(decoded.args[0]).toBe(DEADLINE);
    expect((decoded.args[1] as Hex[])[0]).toBe(encodeExactInputSingle(params()));
    expect(SWAP_ROUTER02).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  it("accepts a compliant fallback payload", () => {
    expect(verdict()).toEqual({ ok: true });
  });

  it("rejects a wrong recipient", () => {
    const result = verdict({ recipient: "0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f" as Address });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_RECIPIENT");
  });

  it("rejects a wrong token", () => {
    const result = verdict({ tokenOut: WETH as Address });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_TOKEN");
  });

  it("accepts the fee-100 tier allowed by PATCH #2b", () => {
    expect(verdict({ fee: 100 })).toEqual({ ok: true });
  });

  it("rejects a non-allowlisted fee tier", () => {
    const result = verdict({ fee: 500 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_FEE_TIER");
  });

  it("rejects amountIn above the cap", () => {
    const result = verdict({ amountIn: MAX_AMOUNT_IN + 1n });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("EXCEEDS_MAX_IN");
  });

  it("rejects an amountOutMinimum below the mandate", () => {
    const result = verdict({ amountOutMinimum: MIN_AMOUNT_OUT - 1n });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("BELOW_MIN_OUT");
  });

  it("rejects a deadline beyond the mandate", () => {
    const result = verdict({}, DEADLINE + 1n);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("DEADLINE_PASSED");
  });

  it("rejects a non-zero sqrt price limit", () => {
    const result = verdict({ sqrtPriceLimitX96: 1n });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_COMMAND");
  });
});
