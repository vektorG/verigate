import { describe, expect, it } from "vitest";
import {
  decodeFunctionData,
  encodeFunctionResult,
  type Address,
  type Hex,
} from "viem";
import {
  QUOTER_V2_ABI,
  decodeQuoteExactInputSingle,
  divergenceBps,
  encodeQuoteExactInputSingle,
  quoteExactInputSingle,
  type QuoterClient,
} from "../../src/uniswap/quoter.js";
import { QUOTER_V2, USDC, WETH } from "../../src/config.js";

const params = {
  tokenIn: USDC as Address,
  tokenOut: WETH as Address,
  amountIn: 1_000_000n,
  fee: 100,
};

describe("quoter", () => {
  it("encodes quoteExactInputSingle exactly", () => {
    const data = encodeQuoteExactInputSingle(params);
    const decoded = decodeFunctionData({ abi: QUOTER_V2_ABI, data });
    expect(decoded.functionName).toBe("quoteExactInputSingle");
    const args = decoded.args[0] as {
      tokenIn: string;
      tokenOut: string;
      amountIn: bigint;
      fee: number;
      sqrtPriceLimitX96: bigint;
    };
    expect(args.tokenIn.toLowerCase()).toBe(USDC.toLowerCase());
    expect(args.tokenOut.toLowerCase()).toBe(WETH.toLowerCase());
    expect(args.amountIn).toBe(1_000_000n);
    expect(args.fee).toBe(100);
    expect(args.sqrtPriceLimitX96).toBe(0n);
  });

  it("round-trips a QuoterV2 result", async () => {
    const raw = encodeFunctionResult({
      abi: QUOTER_V2_ABI,
      functionName: "quoteExactInputSingle",
      result: [21_154_552_421_322n, 364_421_650_833_397_269_484_417_506_468_284n, 1, 50_000n],
    });
    const client: QuoterClient = {
      call: async ({ to, data }) => {
        expect(to.toLowerCase()).toBe(QUOTER_V2.toLowerCase());
        expect(data).toBe(encodeQuoteExactInputSingle(params));
        return { data: raw };
      },
    };
    const result = await quoteExactInputSingle(client, params);
    expect(result.amountOut).toBe(21_154_552_421_322n);
    expect(result.initializedTicksCrossed).toBe(1);
    expect(result.poolFee).toBe(100);
    expect(decodeQuoteExactInputSingle(raw).amountOut).toBe(
      21_154_552_421_322n,
    );
  });

  it("computes bps divergence against the larger amount", () => {
    expect(divergenceBps(10_000n, 10_000n)).toBe(0n);
    expect(divergenceBps(10_000n, 9_950n)).toBe(50n);
    expect(divergenceBps(9_950n, 10_000n)).toBe(50n);
    expect(divergenceBps(10_000n, 9_000n)).toBe(1_000n);
  });

  it("surfaces revert data", async () => {
    const client: QuoterClient = {
      call: async () => {
        throw Object.assign(new Error("reverted"), {
          data: "0xdeadbeef" as Hex,
        });
      },
    };
    await expect(quoteExactInputSingle(client, params)).rejects.toMatchObject({
      name: "QuoterError",
      revertData: "0xdeadbeef",
    });
  });
});
