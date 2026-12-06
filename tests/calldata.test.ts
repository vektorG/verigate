import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import {
  checkCalldataAgainstMandate,
  checkSlippageFloors,
  decodeCalldata,
} from "../src/core/calldata.js";
import { SWAP_ROUTER02, USDC, WETH } from "../src/config.js";
import {
  DEADLINE,
  MAX_AMOUNT_IN,
  MIN_AMOUNT_OUT,
  NOW,
  RECIPIENT,
  agentAccount,
  buildRawV3Calldata,
  buildTestIntent,
  buildTestMandate,
  buildV3SwapCalldata,
  floorFor,
} from "./helpers/fixtures.js";

function decodeOrThrow(calldata: Hex) {
  const decoded = decodeCalldata(calldata);
  if (!decoded.ok) {
    throw new Error(`expected decode to succeed, got ${decoded.code}: ${decoded.details}`);
  }
  return decoded.data;
}

describe("calldata", () => {
  it("decodes a valid V3_SWAP_EXACT_IN fixture and extracts every field", () => {
    const data = decodeOrThrow(buildV3SwapCalldata());
    expect(data.swaps).toHaveLength(1);
    const swap = data.swaps[0]!;

    expect(swap.recipient.toLowerCase()).toBe(RECIPIENT.toLowerCase());
    expect(swap.amountIn).toBe(MAX_AMOUNT_IN);
    expect(swap.amountOutMin).toBe(MIN_AMOUNT_OUT);
    expect(swap.tokenIn.toLowerCase()).toBe(WETH.toLowerCase());
    expect(swap.tokenOut.toLowerCase()).toBe(USDC.toLowerCase());
    expect(
      swap.path.map((hop) => ({
        tokenIn: hop.tokenIn.toLowerCase(),
        tokenOut: hop.tokenOut.toLowerCase(),
        fee: hop.fee,
      })),
    ).toEqual([
      { tokenIn: WETH.toLowerCase(), tokenOut: USDC.toLowerCase(), fee: 3000 },
    ]);
    expect(swap.minHopPriceX36).toEqual([
      floorFor(MAX_AMOUNT_IN, MIN_AMOUNT_OUT),
    ]);
    expect(data.deadline).toBe(DEADLINE);
    expect(data.commandTypes).toEqual([0]);
  });

  it("round-trip: decoded fields equal what the fixture encoded", () => {
    const encoded = {
      recipient: agentAccount.address,
      amountIn: MAX_AMOUNT_IN / 2n,
      amountOutMin: MIN_AMOUNT_OUT / 2n,
      deadline: DEADLINE + 12n,
    };
    const data = decodeOrThrow(buildV3SwapCalldata(encoded));
    const swap = data.swaps[0]!;
    expect(swap.recipient.toLowerCase()).toBe(encoded.recipient.toLowerCase());
    expect(swap.amountIn).toBe(encoded.amountIn);
    expect(swap.amountOutMin).toBe(encoded.amountOutMin);
    expect(data.deadline).toBe(encoded.deadline);
    expect(swap.minHopPriceX36).toEqual([
      floorFor(encoded.amountIn, encoded.amountOutMin),
    ]);
  });

  it("flags a weakened minHopPriceX36 with SLIPPAGE_FLOOR_TAMPERED", () => {
    const floor = floorFor(MAX_AMOUNT_IN, MIN_AMOUNT_OUT);
    const data = decodeOrThrow(
      buildV3SwapCalldata({ floors: [floor / 2n] }),
    );
    const result = checkSlippageFloors(data.swaps[0]!, MIN_AMOUNT_OUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SLIPPAGE_FLOOR_TAMPERED");
  });

  it("flags a removed minHopPriceX36 array with SLIPPAGE_FIELD_MISSING", () => {
    const result = decodeCalldata(buildV3SwapCalldata({ omitFloors: true }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SLIPPAGE_FIELD_MISSING");
  });

  it("flags an empty minHopPriceX36 array with SLIPPAGE_FIELD_MISSING", () => {
    const result = decodeCalldata(
      buildRawV3Calldata({
        recipient: RECIPIENT,
        tokenIn: WETH as Address,
        tokenOut: USDC as Address,
        amountIn: MAX_AMOUNT_IN,
        amountOutMin: MIN_AMOUNT_OUT,
        deadline: DEADLINE,
        floors: [],
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SLIPPAGE_FIELD_MISSING");
  });

  it("flags a wrong recipient with UNALLOWED_RECIPIENT", () => {
    const data = decodeOrThrow(
      buildV3SwapCalldata({ recipient: agentAccount.address }),
    );
    const result = checkCalldataAgainstMandate(
      data,
      buildTestMandate(),
      buildTestIntent(),
      NOW,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_RECIPIENT");
  });

  it("flags a wrong path token with UNALLOWED_TOKEN", () => {
    const data = decodeOrThrow(
      buildV3SwapCalldata({ tokenOut: WETH as Address }),
    );
    const result = checkCalldataAgainstMandate(
      data,
      buildTestMandate(),
      buildTestIntent(),
      NOW,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_TOKEN");
  });

  it("flags an unallowed target router with UNALLOWED_ROUTER", () => {
    const data = decodeOrThrow(buildV3SwapCalldata());
    const result = checkCalldataAgainstMandate(
      data,
      buildTestMandate(),
      buildTestIntent({ router: SWAP_ROUTER02 as Address }),
      NOW,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_ROUTER");
  });

  it("flags a deadline beyond the mandate with DEADLINE_PASSED", () => {
    const data = decodeOrThrow(
      buildV3SwapCalldata({ deadline: DEADLINE + 1n }),
    );
    const result = checkCalldataAgainstMandate(
      data,
      buildTestMandate(),
      buildTestIntent(),
      NOW,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("DEADLINE_PASSED");
  });

  it("flags garbage bytes with DECODE_FAILED", () => {
    const result = decodeCalldata("0xdeadbeef");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("DECODE_FAILED");
  });
});
