import { createRequire } from "node:module";
import {
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../../src/config.js";
import type { Mandate, Quote, SwapIntent } from "../../src/types.js";

const require = createRequire(import.meta.url);
const sdk = require("@uniswap/universal-router-sdk") as typeof import("@uniswap/universal-router-sdk");

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const V3_EXACT_IN_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "bytes" },
  { type: "bool" },
] as const;

const V3_EXACT_IN_WITH_FLOORS_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "bytes" },
  { type: "bool" },
  { type: "uint256[]" },
] as const;

/** Deterministic Anvil-style test keys. Public test material only. */
export const OWNER_PRIVATE_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
export const AGENT_PRIVATE_KEY =
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as const;

export const ownerAccount = privateKeyToAccount(OWNER_PRIVATE_KEY);
export const agentAccount = privateKeyToAccount(AGENT_PRIVATE_KEY);

export const RECIPIENT = ownerAccount.address;
export const DEADLINE = 1_900_000_000n;
export const NOW = 1_899_999_000n;
export const MAX_AMOUNT_IN = 10n ** 18n; // 1 WETH
export const MIN_AMOUNT_OUT = 2_000n * 10n ** 6n; // 2,000 USDC

export function pathFor(
  tokenIn: Address = WETH as Address,
  tokenOut: Address = USDC as Address,
  fee = 3000,
): Hex {
  return encodePacked(
    ["address", "uint24", "address"],
    [tokenIn, fee, tokenOut],
  );
}

/** Floor that implies exactly `minAmountOut` for an exact-in amount. */
export function floorFor(
  amountIn: bigint,
  minAmountOut: bigint,
): bigint {
  const oneX36 = 10n ** 36n;
  return (minAmountOut * oneX36 + amountIn - 1n) / amountIn;
}

export interface CalldataFixtureOptions {
  recipient?: Address;
  tokenIn?: Address;
  tokenOut?: Address;
  fee?: number;
  amountIn?: bigint;
  amountOutMin?: bigint;
  deadline?: bigint;
  floors?: bigint[];
  /** Encode the legacy 5-field tuple (no minHopPriceX36 field at all). */
  omitFloors?: boolean;
}

/**
 * Offline Universal Router 2.1.2 calldata fixture. The modern path is built
 * with the SDK's RoutePlanner/addCommand (which encodes minHopPriceX36 when
 * given UniversalRouterVersion.V2_1_2); the legacy-missing-field variant is
 * hand-encoded so the decoder can be tested against old calldata.
 */
export function buildV3SwapCalldata(
  options: CalldataFixtureOptions = {},
): Hex {
  const recipient = options.recipient ?? RECIPIENT;
  const tokenIn = options.tokenIn ?? (WETH as Address);
  const tokenOut = options.tokenOut ?? (USDC as Address);
  const amountIn = options.amountIn ?? MAX_AMOUNT_IN;
  const amountOutMin = options.amountOutMin ?? MIN_AMOUNT_OUT;
  const deadline = options.deadline ?? DEADLINE;
  const path = pathFor(tokenIn, tokenOut, options.fee ?? 3000);
  const floors = options.floors ?? [floorFor(amountIn, amountOutMin)];

  if (options.omitFloors === true) {
    const input = encodeAbiParameters(V3_EXACT_IN_ABI, [
      recipient,
      amountIn,
      amountOutMin,
      path,
      true,
    ]);
    const commands = "0x00" as Hex;
    return encodeFunctionData({
      abi: EXECUTE_ABI,
      functionName: "execute",
      args: [commands, [input], deadline],
    });
  }

  const planner = new sdk.RoutePlanner();
  planner.addCommand(
    sdk.CommandType.V3_SWAP_EXACT_IN,
    [recipient, amountIn, amountOutMin, path, true, floors],
    false,
    sdk.UniversalRouterVersion.V2_1_2,
  );
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [planner.commands as Hex, planner.inputs as Hex[], deadline],
  });
}

/** Hand-encode a modern 6-field tuple directly (used for empty floor arrays). */
export function buildRawV3Calldata(input: {
  recipient: Address;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOutMin: bigint;
  deadline: bigint;
  floors: bigint[];
}): Hex {
  const encoded = encodeAbiParameters(V3_EXACT_IN_WITH_FLOORS_ABI, [
    input.recipient,
    input.amountIn,
    input.amountOutMin,
    pathFor(input.tokenIn, input.tokenOut),
    true,
    input.floors,
  ]);
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: ["0x00" as Hex, [encoded], input.deadline],
  });
}

export function buildTestMandate(overrides: Partial<Mandate> = {}): Mandate {
  return {
    owner: ownerAccount.address,
    agent: agentAccount.address,
    tokenIn: WETH as Address,
    tokenOut: USDC as Address,
    maxAmountIn: MAX_AMOUNT_IN,
    minAmountOut: MIN_AMOUNT_OUT,
    allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
    recipient: RECIPIENT,
    deadline: DEADLINE,
    nonce: 1n,
    ...overrides,
  };
}

export function buildTestIntent(overrides: Partial<SwapIntent> = {}): SwapIntent {
  return {
    tokenIn: WETH as Address,
    tokenOut: USDC as Address,
    amountIn: MAX_AMOUNT_IN,
    minAmountOut: MIN_AMOUNT_OUT,
    recipient: RECIPIENT,
    router: UNIVERSAL_ROUTER_2_1_2 as Address,
    deadline: DEADLINE,
    ...overrides,
  };
}

export function buildTestQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    tokenIn: WETH as Address,
    tokenOut: USDC as Address,
    amountIn: MAX_AMOUNT_IN,
    amountOut: MIN_AMOUNT_OUT,
    source: "fixture",
    ...overrides,
  };
}
