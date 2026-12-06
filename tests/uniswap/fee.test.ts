import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import {
  ClassicQuoteSchema,
  v3Hops,
} from "../../src/uniswap/api.js";
import {
  checkCalldataAgainstMandate,
  decodeCalldata,
} from "../../src/core/calldata.js";
import {
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../../src/config.js";
import {
  NOW,
  RECIPIENT,
  buildTestIntent,
  buildTestMandate,
  buildV3SwapCalldata,
  floorFor,
} from "../helpers/fixtures.js";

const quoteFixture = JSON.parse(
  readFileSync(new URL("./fixtures/quote.json", import.meta.url), "utf8"),
) as { quote: unknown };

describe("route fee handling (PATCH #2b)", () => {
  it("reads fee 100 from the real fixture and fee 3000 from a mutated route", () => {
    const quote = ClassicQuoteSchema.parse(quoteFixture.quote);
    expect(v3Hops(quote)[0]?.fee).toBe(100);

    const mutated = structuredClone(quote);
    mutated.route[0]![0] = {
      ...mutated.route[0]![0]!,
      fee: "3000",
    };
    expect(v3Hops(mutated)[0]?.fee).toBe(3000);
  });

  it("accepts fee 100 and 3000, rejects 500 and 10000", () => {
    const amountIn = 1_000_000n;
    const amountOutMin = 21_047_881_983_374n;
    const mandate = buildTestMandate({
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      maxAmountIn: 5_000_000n,
      minAmountOut: amountOutMin,
      recipient: RECIPIENT,
    });
    const intent = buildTestIntent({
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn,
      minAmountOut: amountOutMin,
      recipient: RECIPIENT,
      router: UNIVERSAL_ROUTER_2_1_2 as Address,
    });

    for (const fee of [100, 3000]) {
      const decoded = decodeCalldata(
        buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          fee,
          amountIn,
          amountOutMin,
          deadline: mandate.deadline,
          floors: [floorFor(amountIn, amountOutMin)],
        }),
      );
      expect(decoded.ok).toBe(true);
      if (!decoded.ok) continue;
      expect(
        checkCalldataAgainstMandate(decoded.data, mandate, intent, NOW),
      ).toEqual({ ok: true });
    }

    for (const fee of [500, 10000]) {
      const decoded = decodeCalldata(
        buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          fee,
          amountIn,
          amountOutMin,
          deadline: mandate.deadline,
          floors: [floorFor(amountIn, amountOutMin)],
        }),
      );
      expect(decoded.ok).toBe(true);
      if (!decoded.ok) continue;
      const result = checkCalldataAgainstMandate(
        decoded.data,
        mandate,
        intent,
        NOW,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("UNALLOWED_FEE_TIER");
    }
  });

  it("uses the route fee, not a constant, when comparing quote amounts", () => {
    const quote = ClassicQuoteSchema.parse(quoteFixture.quote);
    const fee100 = v3Hops(quote)[0]!;
    const mutated = structuredClone(quote);
    mutated.route[0]![0] = { ...mutated.route[0]![0]!, fee: "3000" };
    const fee3000 = v3Hops(mutated)[0]!;

    expect(fee100.fee).not.toBe(fee3000.fee);
    // The per-hop amounts are a property of the quote, not of the fee constant.
    expect(fee100.amountOut).toBe(fee3000.amountOut);
    expect(fee100.amountIn).toBe(fee3000.amountIn);
  });
});
