import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import {
  verifyUniswapSwap,
  type UniswapVerifyResult,
  type VerifyUniswapOptions,
} from "../../src/uniswap/verify.js";
import type { Mandate, Quote } from "../../src/types.js";
import { captured } from "../src/lib/captured";
import { DEFAULT_FIELDS, buildMandate, runVerifier } from "../src/lib/verifier";

/**
 * N2 parity: the UI verifier is imported from `src/browser.ts`, which re-exports
 * the backend module. This test drives both entry points over the happy payload
 * and all nine recorded attacks and requires byte-identical verdict codes.
 */

const mandate: Mandate = buildMandate(DEFAULT_FIELDS);
const signature = captured.mandate.signature as Hex;
const now = BigInt(captured.verifyNow);

function options(): VerifyUniswapOptions {
  return {
    dailyCap: BigInt(DEFAULT_FIELDS.dailyCap),
    allowedFeeTiers: DEFAULT_FIELDS.feeTiers
      .split(",")
      .map((part) => Number.parseInt(part.trim(), 10)),
    ledger: { getSpentToday: () => BigInt(DEFAULT_FIELDS.spentToday) },
  };
}

function backendRun(calldata: Hex, apiAmountOut?: string): Promise<UniswapVerifyResult> {
  const amountIn = captured.hardened.decoded.amountIn;
  const apiQuote: Quote = {
    tokenIn: mandate.tokenIn,
    tokenOut: mandate.tokenOut,
    amountIn: BigInt(amountIn),
    amountOut: BigInt(apiAmountOut ?? captured.quotes.api.amountOut),
    source: captured.quotes.api.source,
  };
  const onchainQuote: Quote = {
    tokenIn: mandate.tokenIn,
    tokenOut: mandate.tokenOut,
    amountIn: BigInt(amountIn),
    amountOut: BigInt(captured.quotes.onchain.amountOut),
    source: captured.quotes.onchain.source,
  };
  return verifyUniswapSwap(
    {
      mandate,
      signature,
      agent: mandate.agent,
      intent: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: BigInt(amountIn),
        minAmountOut: mandate.minAmountOut,
        recipient: mandate.recipient,
        router: mandate.allowedRouter as Address,
        deadline: mandate.deadline,
      },
      apiQuote,
      onchainQuote,
      swap: {
        to: mandate.allowedRouter as Address,
        data: calldata,
        value: 0n,
        chainId: captured.chain.chainId,
      },
      now,
    },
    options(),
  );
}

function codeOf(result: UniswapVerifyResult): string {
  return result.ok ? "OK" : result.code;
}

describe("UI/backend verifier parity (N2)", () => {
  it("allows the hardened payload through both entry points", async () => {
    const ui = await runVerifier({
      calldata: captured.hardened.calldata,
      fields: DEFAULT_FIELDS,
    });
    const backend = await backendRun(captured.hardened.calldata);
    expect(ui.ok).toBe(true);
    expect(backend.ok).toBe(true);
    expect(codeOf(ui)).toBe(codeOf(backend));
  });

  it("blocks the raw payload with SLIPPAGE_FIELD_MISSING in both", async () => {
    const ui = await runVerifier({
      calldata: captured.raw.calldata,
      fields: DEFAULT_FIELDS,
    });
    const backend = await backendRun(captured.raw.calldata);
    expect(codeOf(ui)).toBe("SLIPPAGE_FIELD_MISSING");
    expect(codeOf(backend)).toBe(codeOf(ui));
  });

  it.each(captured.attacks.map((attack) => [attack.id, attack] as const))(
    "attack %s returns the recorded code from both entry points",
    async (_id, attack) => {
      const apiAmountOut = attack.apiQuote?.amountOut;
      const ui = await runVerifier({
        calldata: attack.calldata,
        fields: DEFAULT_FIELDS,
        ...(apiAmountOut !== undefined ? { apiQuoteAmountOut: apiAmountOut } : {}),
      });
      const backend = await backendRun(attack.calldata, apiAmountOut);
      expect(ui.ok).toBe(false);
      expect(codeOf(ui)).toBe(attack.expected);
      expect(codeOf(backend)).toBe(codeOf(ui));
    },
  );

  it("covers nine unique attacks", () => {
    expect(captured.attacks).toHaveLength(9);
    expect(new Set(captured.attacks.map((attack) => attack.id)).size).toBe(9);
  });
});
