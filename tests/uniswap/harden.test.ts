import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  decodeFunctionData,
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { buildMandate, signMandate } from "../../src/core/mandate.js";
import {
  checkSlippageFloors,
  type DecodedSwap,
} from "../../src/core/calldata.js";
import {
  ONE_X36,
  encodeV3ExactInInput,
  hardenCalldata,
  singleHopFloor,
} from "../../src/uniswap/harden.js";
import {
  parseUniversalRouterCall,
} from "../../src/uniswap/commands.js";
import { verifyUniswapSwap } from "../../src/uniswap/verify.js";
import {
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../../src/config.js";
import type { Mandate } from "../../src/types.js";
import {
  RECIPIENT,
  agentAccount,
  ownerAccount,
} from "../helpers/fixtures.js";

const require = (await import("node:module")).createRequire(import.meta.url);

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const swapFixture = JSON.parse(
  readFileSync(new URL("./fixtures/swap.json", import.meta.url), "utf8"),
) as { swap: { data: Hex } };

const RAW = swapFixture.swap.data;

function asBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  return BigInt(String(value));
}

function rawFields() {
  const parsed = parseUniversalRouterCall(RAW);
  const v3 = parsed.commands.find(
    (command) => command.name === "V3_SWAP_EXACT_IN",
  );
  if (v3 === undefined) throw new Error("fixture has no V3 swap");
  const path = v3.params.get("path") as {
    tokenIn: Address;
    tokenOut: Address;
    fee: number;
  }[];
  return {
    parsed,
    v3,
    amountIn: asBigInt(v3.params.get("amountIn")),
    amountOutMin: asBigInt(v3.params.get("amountOutMin")),
    recipient: v3.params.get("recipient") as Address,
    path,
    deadline: parsed.deadline,
  };
}

function mandateForRaw(overrides: Partial<Mandate> = {}): Mandate {
  const f = rawFields();
  return buildMandate({
    owner: ownerAccount.address,
    agent: agentAccount.address,
    tokenIn: f.path[0]!.tokenIn,
    tokenOut: f.path[f.path.length - 1]!.tokenOut,
    maxAmountIn: 5_000_000n,
    minAmountOut: f.amountOutMin,
    allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
    recipient: f.recipient,
    deadline: f.deadline + 100n,
    nonce: 1n,
    ...overrides,
  });
}

function replaceV3Input(
  calldata: Hex,
  build: (fields: ReturnType<typeof rawFields>) => Hex,
): Hex {
  const decoded = decodeFunctionData({ abi: EXECUTE_ABI, data: calldata });
  const [commands, inputs, deadline] = decoded.args as unknown as [
    Hex,
    readonly Hex[],
    bigint,
  ];
  const f = rawFields();
  const index = f.parsed.commands.findIndex(
    (command) => command.name === "V3_SWAP_EXACT_IN",
  );
  const next = [...inputs];
  next[index] = build(f);
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [commands, next, deadline],
  });
}

describe("calldata hardening", () => {
  it("turns an empty minHopPriceX36 array into one exact floor", async () => {
    const mandate = mandateForRaw();
    const hardened = await hardenCalldata(RAW, { mandate });
    expect(hardened.ok).toBe(true);
    if (!hardened.ok) return;
    expect(hardened.hopCount).toBe(1);
    expect(hardened.floors).toHaveLength(1);
    expect(hardened.floors[0]).toBe(
      singleHopFloor(mandate.minAmountOut, rawFields().amountIn),
    );
    expect(hardened.floors[0]! > 0n).toBe(true);

    const decoded = parseUniversalRouterCall(hardened.calldata);
    const v3 = decoded.commands.find(
      (command) => command.name === "V3_SWAP_EXACT_IN",
    );
    const floors = v3?.params.get("minHopPriceX36") as unknown[] | undefined;
    expect(floors).toHaveLength(1);
    expect(asBigInt(floors?.[0])).toBe(hardened.floors[0]);
  });

  it("changes exactly one field: V3_SWAP_EXACT_IN.minHopPriceX36", async () => {
    const hardened = await hardenCalldata(RAW, { mandate: mandateForRaw() });
    expect(hardened.ok).toBe(true);
    if (!hardened.ok) return;
    expect(hardened.changedFields).toHaveLength(1);
    expect(hardened.changedFields[0]).toMatchObject({
      command: "V3_SWAP_EXACT_IN",
      field: "minHopPriceX36",
      before: "[]",
    });
    expect(hardened.changedFields[0]!.after).not.toBe("[]");
  });

  it("derives per-hop floors from sequential quotes for multi-hop paths", async () => {
    const path = [
      { tokenIn: USDC as Address, tokenOut: WETH as Address, fee: 100 },
      { tokenIn: WETH as Address, tokenOut: USDC as Address, fee: 3000 },
    ];
    const raw = encodeFunctionData({
      abi: EXECUTE_ABI,
      functionName: "execute",
      args: [
        "0x00" as Hex,
        [
          encodeV3ExactInInput({
            recipient: RECIPIENT,
            amountIn: 1_000_000n,
            amountOutMin: 900_000n,
            path,
            payerIsUser: true,
            minHopPriceX36: [],
          }),
        ],
        1_900_000_000n,
      ],
    });
    const mandate = buildMandate({
      owner: ownerAccount.address,
      agent: agentAccount.address,
      tokenIn: USDC as Address,
      tokenOut: USDC as Address,
      maxAmountIn: 1_000_000n,
      minAmountOut: 900_000n,
      allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
      recipient: RECIPIENT,
      deadline: 1_900_000_100n,
      nonce: 1n,
    });
    const quotes = [500_000n, 450_000n];
    let call = 0;
    const hardened = await hardenCalldata(raw, {
      mandate,
      quoter: async () => quotes[call++]!,
    });
    expect(hardened.ok).toBe(true);
    if (!hardened.ok) return;
    expect(hardened.floors).toEqual([
      (500_000n * ONE_X36) / 1_000_000n,
      (900_000n * ONE_X36) / 500_000n,
    ]);
    expect(hardened.floors).toHaveLength(2);
  });

  it("fails closed when a multi-hop quote cannot be derived", async () => {
    const path = [
      { tokenIn: USDC as Address, tokenOut: WETH as Address, fee: 100 },
      { tokenIn: WETH as Address, tokenOut: USDC as Address, fee: 3000 },
    ];
    const raw = encodeFunctionData({
      abi: EXECUTE_ABI,
      functionName: "execute",
      args: [
        "0x00" as Hex,
        [
          encodeV3ExactInInput({
            recipient: RECIPIENT,
            amountIn: 1_000_000n,
            amountOutMin: 900_000n,
            path,
            payerIsUser: true,
            minHopPriceX36: [],
          }),
        ],
        1_900_000_000n,
      ],
    });
    const mandate = buildMandate({
      owner: ownerAccount.address,
      agent: agentAccount.address,
      tokenIn: USDC as Address,
      tokenOut: USDC as Address,
      maxAmountIn: 1_000_000n,
      minAmountOut: 900_000n,
      allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
      recipient: RECIPIENT,
      deadline: 1_900_000_100n,
      nonce: 1n,
    });
    const hardened = await hardenCalldata(raw, { mandate });
    expect(hardened.ok).toBe(false);
    if (!hardened.ok) expect(hardened.code).toBe("SLIPPAGE_FIELD_MISSING");
  });

  it("hardened payload passes the verifier", async () => {
    const mandate = mandateForRaw();
    const signature = await signMandate(ownerAccount, mandate);
    const hardened = await hardenCalldata(RAW, { mandate });
    expect(hardened.ok).toBe(true);
    if (!hardened.ok) return;
    const f = rawFields();
    const now = f.deadline - 100n;
    const result = await verifyUniswapSwap({
      mandate,
      signature,
      agent: agentAccount.address,
      intent: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: f.amountIn,
        minAmountOut: mandate.minAmountOut,
        recipient: mandate.recipient,
        router: UNIVERSAL_ROUTER_2_1_2 as Address,
        deadline: mandate.deadline,
      },
      apiQuote: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: f.amountIn,
        amountOut: f.amountOutMin * 2n,
        source: "test",
      },
      onchainQuote: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: f.amountIn,
        amountOut: f.amountOutMin * 2n,
        source: "test",
      },
      swap: {
        to: UNIVERSAL_ROUTER_2_1_2 as Address,
        data: hardened.calldata,
        value: 0n,
        chainId: 11155111,
      },
      now,
    });
    expect(result.ok).toBe(true);
  });

  it("a weakened hardened floor is blocked", async () => {
    const mandate = mandateForRaw();
    const signature = await signMandate(ownerAccount, mandate);
    const hardened = await hardenCalldata(RAW, { mandate });
    expect(hardened.ok).toBe(true);
    if (!hardened.ok) return;
    const weakened = replaceV3Input(hardened.calldata, (f) =>
      encodeV3ExactInInput({
        recipient: f.recipient,
        amountIn: f.amountIn,
        amountOutMin: f.amountOutMin,
        path: f.path,
        payerIsUser: true,
        minHopPriceX36: [hardened.floors[0]! / 2n],
      }),
    );
    const f = rawFields();
    const result = await verifyUniswapSwap({
      mandate,
      signature,
      agent: agentAccount.address,
      intent: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: f.amountIn,
        minAmountOut: mandate.minAmountOut,
        recipient: mandate.recipient,
        router: UNIVERSAL_ROUTER_2_1_2 as Address,
        deadline: mandate.deadline,
      },
      apiQuote: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: f.amountIn,
        amountOut: f.amountOutMin * 2n,
        source: "test",
      },
      onchainQuote: {
        tokenIn: mandate.tokenIn,
        tokenOut: mandate.tokenOut,
        amountIn: f.amountIn,
        amountOut: f.amountOutMin * 2n,
        source: "test",
      },
      swap: {
        to: UNIVERSAL_ROUTER_2_1_2 as Address,
        data: weakened,
        value: 0n,
        chainId: 11155111,
      },
      now: f.deadline - 100n,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SLIPPAGE_FLOOR_TAMPERED");
  });

  it("accepts the exact BigInt floor without a 1-wei false positive", () => {
    const amountIn = 7n;
    const minAmountOut = 5n;
    const floor = (minAmountOut * ONE_X36) / amountIn;
    const swap: DecodedSwap = {
      recipient: RECIPIENT,
      amountIn,
      amountOutMin: minAmountOut,
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      path: [{ tokenIn: USDC as Address, tokenOut: WETH as Address, fee: 3000 }],
      minHopPriceX36: [floor],
    };
    const result = checkSlippageFloors(swap, minAmountOut);
    expect(result.ok).toBe(true);
  });
});
