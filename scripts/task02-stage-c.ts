import "dotenv/config";
import { readFileSync } from "node:fs";
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import {
  CHAIN_ID,
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../src/config.js";
import type { Mandate, Quote } from "../src/types.js";
import { parseUniversalRouterCall } from "../src/uniswap/commands.js";
import {
  encodeV3ExactInInput,
  hardenCalldata,
} from "../src/uniswap/harden.js";
import { verifyUniswapSwap } from "../src/uniswap/verify.js";
import { saveJson } from "./ens-common.js";

const CONTEXT_PATH = "data/task02-patch2b.json";
const EVIDENCE_PATH = "data/uniswap-evidence.json";

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  if (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { toString?: unknown }).toString === "function"
  ) {
    const text = String(value);
    if (/^\d+$/.test(text)) return BigInt(text);
  }
  throw new Error(`cannot convert ${field} to bigint`);
}

interface RawV3 {
  recipient: Address;
  amountIn: bigint;
  amountOutMin: bigint;
  path: { tokenIn: Address; tokenOut: Address; fee: number }[];
  payerIsUser: boolean;
  floors: bigint[];
}

function outer(calldata: Hex) {
  const decoded = decodeFunctionData({ abi: EXECUTE_ABI, data: calldata });
  const [commands, inputs, deadline] = decoded.args as unknown as [
    Hex,
    readonly Hex[],
    bigint,
  ];
  return { commands, inputs: [...inputs], deadline };
}

function encodeOuter(
  commands: Hex,
  inputs: readonly Hex[],
  deadline: bigint,
): Hex {
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [commands, [...inputs], deadline],
  });
}

function readV3(calldata: Hex): { index: number; v3: RawV3; parsed: ReturnType<typeof parseUniversalRouterCall> } {
  const parsed = parseUniversalRouterCall(calldata);
  const index = parsed.commands.findIndex(
    (command) => command.name === "V3_SWAP_EXACT_IN",
  );
  if (index < 0) throw new Error("no V3 command");
  const params = parsed.commands[index]!.params;
  const floors = params.get("minHopPriceX36");
  return {
    index,
    parsed,
    v3: {
      recipient: params.get("recipient") as Address,
      amountIn: toBigInt(params.get("amountIn"), "amountIn"),
      amountOutMin: toBigInt(params.get("amountOutMin"), "amountOutMin"),
      path: params.get("path") as RawV3["path"],
      payerIsUser: params.get("payerIsUser") as boolean,
      floors: Array.isArray(floors)
        ? floors.map((floor, i) => toBigInt(floor, `floor[${i}]`))
        : [],
    },
  };
}

function rebuildV3(
  calldata: Hex,
  overrides: Partial<RawV3>,
): Hex {
  const { index, v3 } = readV3(calldata);
  const o = outer(calldata);
  const next = [...o.inputs];
  next[index] = encodeV3ExactInInput({
    recipient: overrides.recipient ?? v3.recipient,
    amountIn: overrides.amountIn ?? v3.amountIn,
    amountOutMin: overrides.amountOutMin ?? v3.amountOutMin,
    path: overrides.path ?? v3.path,
    payerIsUser: overrides.payerIsUser ?? v3.payerIsUser,
    minHopPriceX36: overrides.floors ?? v3.floors,
  });
  return encodeOuter(o.commands, next, o.deadline);
}

function setDeadline(calldata: Hex, deadline: bigint): Hex {
  const o = outer(calldata);
  return encodeOuter(o.commands, o.inputs, deadline);
}

function injectUnknownCommand(calldata: Hex): Hex {
  const o = outer(calldata);
  const v2Input = encodeAbiParameters(
    [
      { type: "address" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "address[]" },
      { type: "bool" },
      { type: "uint256[]" },
    ],
    [
      o.inputs.length > 0 ? (readV3(calldata).v3.recipient as Address) : WETH,
      1_000_000n,
      1n,
      [USDC, WETH],
      true,
      [],
    ],
  );
  return encodeOuter(
    `${o.commands}08` as Hex,
    [...o.inputs, v2Input],
    o.deadline,
  );
}

async function main(): Promise<void> {
  const context = JSON.parse(
    readFileSync(CONTEXT_PATH, "utf8"),
  ) as Record<string, any>;

  const stored = context.mandate.mandate as Record<string, string>;
  const mandate: Mandate = {
    owner: stored.owner as Address,
    agent: stored.agent as Address,
    tokenIn: stored.tokenIn as Address,
    tokenOut: stored.tokenOut as Address,
    maxAmountIn: BigInt(stored.maxAmountIn!),
    minAmountOut: BigInt(stored.minAmountOut!),
    allowedRouter: stored.allowedRouter as Address,
    recipient: stored.recipient as Address,
    deadline: BigInt(stored.deadline!),
    nonce: BigInt(stored.nonce!),
  };
  const signature = context.mandate.signature as Hex;
  const hardened = context.hardening.hardenedCalldata as Hex;
  const amountIn = BigInt(context.hardening.rawDecoded.amountIn);
  const apiAmountOut = BigInt(context.quote.apiAmountOut);
  const quoterAmountOut = BigInt(context.quote.quoter.amountOut);
  const routeFee = Number(context.quote.routeFee);
  const now = mandate.deadline - 100n;

  const apiQuote: Quote = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn,
    amountOut: apiAmountOut,
    source: "uniswap-api",
  };
  const onchainQuote: Quote = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn,
    amountOut: quoterAmountOut,
    source: "quoter-v2",
  };
  const intent = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn,
    minAmountOut: mandate.minAmountOut,
    recipient: mandate.recipient,
    router: UNIVERSAL_ROUTER_2_1_2 as Address,
    deadline: mandate.deadline,
  };

  // Recompute the field-level diff with normalized BigInt floors so the
  // evidence records a readable before/after instead of ethers BigNumber
  // internals. This does not broadcast or change the payload.
  const refreshed = await hardenCalldata(
    context.hardening.rawCalldata as Hex,
    { mandate },
  );
  if (!refreshed.ok) {
    throw new Error(
      `evidence diff refresh failed: ${refreshed.code}: ${refreshed.details}`,
    );
  }
  context.hardening.changedFields = refreshed.changedFields;
  context.hardening.floors = refreshed.floors.map(String);

  const base = readV3(hardened);
  const floor = base.v3.floors[0]!;
  const wrongRecipient = "0x55e6b3638fF4191dC5824120103Ebe90aA2388f6" as Address;

  const attacks = [
    {
      id: "weaken-floor",
      expected: "SLIPPAGE_FLOOR_TAMPERED",
      calldata: rebuildV3(hardened, { floors: [floor / 2n] }),
    },
    {
      id: "empty-floors",
      expected: "SLIPPAGE_FIELD_MISSING",
      calldata: rebuildV3(hardened, { floors: [] }),
    },
    {
      id: "wrong-recipient",
      expected: "UNALLOWED_RECIPIENT",
      calldata: (() => {
        const { index } = readV3(hardened);
        const o = outer(hardened);
        const next = [...o.inputs];
        next[index] = encodeV3ExactInInput({
          ...base.v3,
          recipient: wrongRecipient,
          minHopPriceX36: base.v3.floors,
        });
        // Also redirect the SWEEP so the effective final recipient is wrong.
        for (let i = 0; i < base.parsed.commands.length; i += 1) {
          const command = base.parsed.commands[i]!;
          if (command.name === "SWEEP") {
            const params = command.params;
            next[i] = encodeAbiParameters(
              [
                { type: "address" },
                { type: "address" },
                { type: "uint256" },
              ],
              [
                params.get("token") as Address,
                wrongRecipient,
                toBigInt(params.get("amountMin"), "amountMin"),
              ],
            );
          }
        }
        return encodeOuter(o.commands, next, o.deadline);
      })(),
    },
    {
      id: "inflate-amountIn",
      expected: "EXCEEDS_MAX_IN",
      calldata: rebuildV3(hardened, {
        amountIn: mandate.maxAmountIn + 1n,
      }),
    },
    {
      id: "swap-path-token",
      expected: "UNALLOWED_TOKEN",
      calldata: rebuildV3(hardened, {
        path: [{ tokenIn: WETH as Address, tokenOut: WETH as Address, fee: routeFee }],
      }),
    },
    {
      id: "bad-fee-tier",
      expected: "UNALLOWED_FEE_TIER",
      calldata: rebuildV3(hardened, {
        path: [{ tokenIn: USDC as Address, tokenOut: WETH as Address, fee: 500 }],
      }),
    },
    {
      id: "deadline-past-mandate",
      expected: "DEADLINE_PASSED",
      calldata: setDeadline(hardened, mandate.deadline + 1n),
    },
    {
      id: "unknown-command",
      expected: "UNALLOWED_COMMAND",
      calldata: injectUnknownCommand(hardened),
    },
    {
      id: "quote-divergence",
      expected: "QUOTE_DIVERGENCE",
      calldata: hardened,
      apiQuote: {
        ...apiQuote,
        amountOut: (apiAmountOut * 99n) / 100n,
      },
    },
  ] as const;

  const results: Record<string, unknown>[] = [];
  for (const attack of attacks) {
    const result = await verifyUniswapSwap({
      mandate,
      signature,
      agent: mandate.agent,
      intent,
      apiQuote: "apiQuote" in attack ? attack.apiQuote : apiQuote,
      onchainQuote,
      swap: {
        to: UNIVERSAL_ROUTER_2_1_2 as Address,
        data: attack.calldata,
        value: 0n,
        chainId: CHAIN_ID,
      },
      now,
    });
    const blocked = !result.ok;
    const code = result.ok ? "OK" : result.code;
    if (!blocked || code !== attack.expected) {
      throw new Error(
        `${attack.id}: expected ${attack.expected}, got ${code}`,
      );
    }
    console.log(`✓ ${attack.id}: ${code}`);
    results.push({
      id: attack.id,
      expected: attack.expected,
      blocked,
      code,
      details: result.ok ? null : result.details,
      diagnostics: result.ok ? [] : result.diagnostics,
      tamperedCalldata: attack.calldata,
      broadcastAttempted: false,
    });
  }

  const stageC = {
    finishedAt: new Date().toISOString(),
    allBlocked: true,
    attackCount: results.length,
    broadcastCalls: 0,
    signingCalls: 0,
    attacks: results,
  };
  context.stageC = stageC;
  saveJson(CONTEXT_PATH, context);
  const evidence = JSON.parse(
    readFileSync(EVIDENCE_PATH, "utf8"),
  ) as Record<string, unknown>;
  const patch = evidence.patch2b as Record<string, any>;
  patch.stageC = stageC;
  patch.hardening.changedFields = refreshed.changedFields;
  patch.hardening.floors = refreshed.floors.map(String);
  evidence.patch2b = patch;
  saveJson(EVIDENCE_PATH, evidence);
  console.log(`\nStage C: ${results.length}/9 attacks blocked; no broadcast.`);
}

main().catch((error: unknown) => {
  console.error(
    `\nStage C failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
