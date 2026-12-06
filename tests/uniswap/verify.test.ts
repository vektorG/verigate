import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { signMandate } from "../../src/core/mandate.js";
import {
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../../src/config.js";
import type { Mandate, Quote, SwapIntent } from "../../src/types.js";
import {
  verifyUniswapSwap,
  type VerifyUniswapRequest,
} from "../../src/uniswap/verify.js";
import {
  DEADLINE,
  NOW,
  RECIPIENT,
  agentAccount,
  buildV3SwapCalldata,
  floorFor,
  ownerAccount,
} from "../helpers/fixtures.js";

const require = createRequire(import.meta.url);
const sdk = require("@uniswap/universal-router-sdk") as typeof import("@uniswap/universal-router-sdk");

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const AMOUNT_IN = 1_000_000n; // 1 USDC
const AMOUNT_OUT = 21_154_552_421_322n; // live QuoterV2 output for fee 100
const MIN_OUT = 21_048_779_659_215n; // AMOUNT_OUT - 50 bps

function mandate(overrides: Partial<Mandate> = {}): Mandate {
  return {
    owner: ownerAccount.address,
    agent: agentAccount.address,
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    maxAmountIn: 5_000_000n,
    minAmountOut: MIN_OUT,
    allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
    recipient: RECIPIENT,
    deadline: DEADLINE,
    nonce: 1n,
    ...overrides,
  };
}

function intent(overrides: Partial<SwapIntent> = {}): SwapIntent {
  return {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: AMOUNT_IN,
    minAmountOut: MIN_OUT,
    recipient: RECIPIENT,
    router: UNIVERSAL_ROUTER_2_1_2 as Address,
    deadline: DEADLINE,
    ...overrides,
  };
}

function quote(overrides: Partial<Quote> = {}): Quote {
  return {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: AMOUNT_IN,
    amountOut: AMOUNT_OUT,
    source: "fixture",
    ...overrides,
  };
}

function swapFor(data: Hex): VerifyUniswapRequest["swap"] {
  return {
    to: UNIVERSAL_ROUTER_2_1_2 as Address,
    data,
    value: 0n,
    chainId: 11155111,
  };
}

async function request(
  overrides: {
    mandate?: Partial<Mandate>;
    intent?: Partial<SwapIntent>;
    calldata?: Hex;
    swap?: Partial<VerifyUniswapRequest["swap"]>;
    apiQuote?: Partial<Quote>;
    onchainQuote?: Partial<Quote>;
  } = {},
): Promise<VerifyUniswapRequest> {
  const m = mandate(overrides.mandate);
  return {
    mandate: m,
    signature: await signMandate(ownerAccount, m),
    intent: intent(overrides.intent),
    agent: agentAccount.address,
    apiQuote: quote(overrides.apiQuote),
    onchainQuote: quote(overrides.onchainQuote),
    swap: {
      ...swapFor(overrides.calldata ?? buildV3SwapCalldata({
        recipient: RECIPIENT,
        tokenIn: USDC as Address,
        tokenOut: WETH as Address,
        amountIn: AMOUNT_IN,
        amountOutMin: MIN_OUT,
        deadline: DEADLINE,
        floors: [floorFor(AMOUNT_IN, MIN_OUT)],
      })),
      ...overrides.swap,
    },
    now: NOW,
  };
}

function expectCode(
  result: Awaited<ReturnType<typeof verifyUniswapSwap>>,
  code: string,
): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.code).toBe(code);
}

function mixedCalldata(): Hex {
  const path = `0x${USDC.slice(2)}000bb8${WETH.slice(2)}` as Hex;
  const planner = new sdk.RoutePlanner();
  planner.addCommand(
    sdk.CommandType.V3_SWAP_EXACT_IN,
    [
      RECIPIENT,
      AMOUNT_IN,
      MIN_OUT,
      path,
      true,
      [floorFor(AMOUNT_IN, MIN_OUT)],
    ],
    false,
    sdk.UniversalRouterVersion.V2_1_2,
  );
  planner.addCommand(
    sdk.CommandType.V2_SWAP_EXACT_IN,
    [RECIPIENT, AMOUNT_IN, MIN_OUT, [USDC, WETH], true, []],
    false,
    sdk.UniversalRouterVersion.V2_1_2,
  );
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [planner.commands as Hex, planner.inputs as Hex[], DEADLINE],
  });
}

describe("uniswap verifier", () => {
  it("happy path: verifies a well-formed UR 2.1.2 swap", async () => {
    const result = await verifyUniswapSwap(await request());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.decoded.effectiveFinalRecipient?.toLowerCase()).toBe(
        RECIPIENT.toLowerCase(),
      );
      expect(result.decoded.swaps[0]?.minHopPriceX36).toEqual([
        floorFor(AMOUNT_IN, MIN_OUT).toString(),
      ]);
      expect(result.diagnostics).toEqual([]);
    }
  });

  it("accepts the fee-100 route allowed by PATCH #2b", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          fee: 100,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [floorFor(AMOUNT_IN, MIN_OUT)],
        }),
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("rejects a non-allowlisted fee tier", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          fee: 500,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [floorFor(AMOUNT_IN, MIN_OUT)],
        }),
      }),
    );
    expectCode(result, "UNALLOWED_FEE_TIER");
    expect(result.diagnostics.some((item) => item.code === "UNALLOWED_FEE_TIER")).toBe(true);
  });

  it("rejects empty minHopPriceX36 with SLIPPAGE_FIELD_MISSING", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [],
        }),
      }),
    );
    expectCode(result, "SLIPPAGE_FIELD_MISSING");
  });

  it("rejects a weakened floor with SLIPPAGE_FLOOR_TAMPERED", async () => {
    const floor = floorFor(AMOUNT_IN, MIN_OUT);
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [floor / 2n],
        }),
      }),
    );
    expectCode(result, "SLIPPAGE_FLOOR_TAMPERED");
  });

  it("rejects a wrong recipient", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: agentAccount.address,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [floorFor(AMOUNT_IN, MIN_OUT)],
        }),
      }),
    );
    expectCode(result, "UNALLOWED_RECIPIENT");
  });

  it("rejects amountIn above the mandate cap", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          amountIn: 5_000_001n,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [floorFor(5_000_001n, MIN_OUT)],
        }),
      }),
    );
    expectCode(result, "EXCEEDS_MAX_IN");
  });

  it("rejects a wrong path token", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: WETH as Address,
          tokenOut: WETH as Address,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE,
          floors: [floorFor(AMOUNT_IN, MIN_OUT)],
        }),
      }),
    );
    expectCode(result, "UNALLOWED_TOKEN");
  });

  it("rejects a deadline beyond the mandate", async () => {
    const result = await verifyUniswapSwap(
      await request({
        calldata: buildV3SwapCalldata({
          recipient: RECIPIENT,
          tokenIn: USDC as Address,
          tokenOut: WETH as Address,
          amountIn: AMOUNT_IN,
          amountOutMin: MIN_OUT,
          deadline: DEADLINE + 1n,
          floors: [floorFor(AMOUNT_IN, MIN_OUT)],
        }),
      }),
    );
    expectCode(result, "DEADLINE_PASSED");
  });

  it("rejects an unknown command", async () => {
    const result = await verifyUniswapSwap(
      await request({ calldata: mixedCalldata() }),
    );
    expectCode(result, "UNALLOWED_COMMAND");
  });

  it("rejects quote divergence above 50 bps", async () => {
    const result = await verifyUniswapSwap(
      await request({
        apiQuote: { amountOut: (AMOUNT_OUT * 99n) / 100n },
      }),
    );
    expectCode(result, "QUOTE_DIVERGENCE");
  });

  it("rejects a non-zero value envelope", async () => {
    const result = await verifyUniswapSwap(
      await request({ swap: { value: 1n } }),
    );
    expectCode(result, "UNALLOWED_VALUE");
  });

  it("rejects a wrong chain id", async () => {
    const result = await verifyUniswapSwap(
      await request({ swap: { chainId: 1 } }),
    );
    expectCode(result, "UNALLOWED_CHAIN");
  });

  it("rejects a wrong router target", async () => {
    const result = await verifyUniswapSwap(
      await request({
        swap: { to: "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E" as Address },
      }),
    );
    expectCode(result, "UNALLOWED_ROUTER");
  });
});
