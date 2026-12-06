import { describe, expect, it, vi } from "vitest";
import type { Address, Hex } from "viem";
import { signMandate } from "../src/core/mandate.js";
import {
  DEFAULT_DAILY_CAP,
  SWAP_ROUTER02,
  USDC,
} from "../src/config.js";
import type { ReasonCode } from "../src/types.js";
import type { VerifyOptions, VerifyRequest, VerifyResult } from "../src/core/verifier.js";
import { verifySwap } from "../src/core/verifier.js";
import {
  DEADLINE,
  MAX_AMOUNT_IN,
  MIN_AMOUNT_OUT,
  NOW,
  agentAccount,
  buildTestIntent,
  buildTestMandate,
  buildTestQuote,
  buildV3SwapCalldata,
  floorFor,
  ownerAccount,
} from "./helpers/fixtures.js";

async function baseRequest(): Promise<VerifyRequest> {
  const mandate = buildTestMandate();
  const signature = await signMandate(ownerAccount, mandate);
  return {
    intent: buildTestIntent(),
    mandate,
    signature,
    agent: agentAccount.address,
    apiQuote: buildTestQuote({ source: "api" }),
    onchainQuote: buildTestQuote({ source: "onchain" }),
    calldata: buildV3SwapCalldata(),
    now: NOW,
  };
}

function expectFailure(result: VerifyResult, code: ReasonCode): void {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error(`expected failure ${code}, got success`);
  expect(result.code).toBe(code);
}

async function runFailure(
  overrides: Partial<VerifyRequest>,
  code: ReasonCode,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  const base = await baseRequest();
  const signSpy = vi.fn(async () => "0xdeadbeef" as Hex);
  const result = await verifySwap(
    { ...base, ...overrides },
    { ...options, signTransaction: signSpy },
  );
  expectFailure(result, code);
  expect(signSpy).not.toHaveBeenCalled();
  return result;
}

describe("verifier", () => {
  it("happy path: ok and signs exactly once", async () => {
    const request = await baseRequest();
    const signSpy = vi.fn(async () => "0xsigned" as Hex);
    const result = await verifySwap(request, { signTransaction: signSpy });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.signature).toBe("0xsigned");
    expect(signSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects a bad signature without signing", async () => {
    const otherMandate = buildTestMandate({ nonce: 99n });
    const wrongSignature = await signMandate(ownerAccount, otherMandate);
    await runFailure({ signature: wrongSignature }, "MANDATE_BAD_SIGNATURE");
  });

  it("rejects an expired mandate without signing", async () => {
    const mandate = buildTestMandate({ deadline: NOW });
    const signature = await signMandate(ownerAccount, mandate);
    await runFailure({ mandate, signature }, "MANDATE_EXPIRED");
  });

  it("rejects a wrong agent without signing", async () => {
    await runFailure({ agent: ownerAccount.address }, "MANDATE_AGENT_MISMATCH");
  });

  it("rejects amountIn above maxAmountIn without signing", async () => {
    await runFailure(
      { intent: buildTestIntent({ amountIn: MAX_AMOUNT_IN + 1n }) },
      "EXCEEDS_MAX_IN",
    );
  });

  it("rejects minAmountOut below the mandate floor without signing", async () => {
    await runFailure(
      { intent: buildTestIntent({ minAmountOut: MIN_AMOUNT_OUT - 1n }) },
      "BELOW_MIN_OUT",
    );
  });

  it("rejects an unallowed token without signing", async () => {
    await runFailure(
      { intent: buildTestIntent({ tokenIn: USDC as Address }) },
      "UNALLOWED_TOKEN",
    );
  });

  it("rejects an unallowed router without signing", async () => {
    await runFailure(
      { intent: buildTestIntent({ router: SWAP_ROUTER02 as Address }) },
      "UNALLOWED_ROUTER",
    );
  });

  it("rejects an unallowed recipient without signing", async () => {
    await runFailure(
      { intent: buildTestIntent({ recipient: agentAccount.address }) },
      "UNALLOWED_RECIPIENT",
    );
  });

  it("rejects when the daily cap is exhausted without signing", async () => {
    await runFailure({}, "DAILY_CAP", {
      ledger: { getSpentToday: () => DEFAULT_DAILY_CAP },
    });
  });

  it("rejects a past intent deadline without signing", async () => {
    await runFailure(
      { intent: buildTestIntent({ deadline: NOW }) },
      "DEADLINE_PASSED",
    );
  });

  it("rejects calldata whose execute deadline exceeds the mandate", async () => {
    await runFailure(
      { calldata: buildV3SwapCalldata({ deadline: DEADLINE + 1n }) },
      "DEADLINE_PASSED",
    );
  });

  it("rejects a tampered minHopPriceX36 without signing", async () => {
    const floor = floorFor(MAX_AMOUNT_IN, MIN_AMOUNT_OUT);
    await runFailure(
      { calldata: buildV3SwapCalldata({ floors: [floor / 2n] }) },
      "SLIPPAGE_FLOOR_TAMPERED",
    );
  });

  it("rejects a removed minHopPriceX36 array without signing", async () => {
    await runFailure(
      { calldata: buildV3SwapCalldata({ omitFloors: true }) },
      "SLIPPAGE_FIELD_MISSING",
    );
  });

  it("rejects garbage calldata without signing", async () => {
    await runFailure({ calldata: "0xdeadbeef" as Hex }, "DECODE_FAILED");
  });

  it("rejects quote divergence beyond tolerance without signing", async () => {
    await runFailure(
      {
        onchainQuote: buildTestQuote({
          amountOut: (MIN_AMOUNT_OUT * 98n) / 100n,
          source: "onchain",
        }),
      },
      "QUOTE_DIVERGENCE",
    );
  });

  it("accepts quote divergence inside a custom tolerance", async () => {
    const request = await baseRequest();
    const signSpy = vi.fn(async () => "0xsigned" as Hex);
    const result = await verifySwap(
      {
        ...request,
        onchainQuote: buildTestQuote({
          amountOut: (MIN_AMOUNT_OUT * 98n) / 100n,
          source: "onchain",
        }),
      },
      { quoteToleranceBps: 500, signTransaction: signSpy },
    );
    expect(result.ok).toBe(true);
    expect(signSpy).toHaveBeenCalledTimes(1);
  });

  it("treats calldata amountIn above maxAmountIn as EXCEEDS_MAX_IN", async () => {
    await runFailure(
      {
        calldata: buildV3SwapCalldata({
          amountIn: MAX_AMOUNT_IN + 1n,
        }),
      },
      "EXCEEDS_MAX_IN",
    );
  });
});
