import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import {
  ADDRESS_THIS,
  CONTRACT_BALANCE,
  MSG_SENDER,
  parseUniversalRouterCall,
} from "../src/uniswap/commands.js";
import { resolveRecipient } from "../src/core/calldata.js";

/**
 * Node-only differential gate. This file is deliberately under `tests/` and
 * uses `createRequire`; it is never imported by `ui/`, so neither the SDK nor
 * this test can enter the browser bundle.
 *
 * Reference: @uniswap/universal-router-sdk CommandParser.parseCalldata(..., V2_1_2)
 * Runtime:   our pure-viem Universal Router parser from src/uniswap/commands.ts
 */

const require = createRequire(import.meta.url);
const sdk = require("@uniswap/universal-router-sdk") as typeof import("@uniswap/universal-router-sdk");
const here = dirname(fileURLToPath(import.meta.url));
const evidence = require(join(here, "../data/uniswap-evidence.json")) as {
  patch2b: {
    hardening: { rawCalldata: Hex; hardenedCalldata: Hex };
    stageC: { attacks: { id: string; tamperedCalldata: Hex }[] };
  };
};

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as Address;
const WETH = "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14" as Address;
const TOKEN_A = "0x1000000000000000000000000000000000000a01" as Address;
const TOKEN_B = "0x2000000000000000000000000000000000000b02" as Address;
const RECIPIENT = "0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f" as Address;
const AGENT = "0x55e6b3638fF4191dC5824120103Ebe90aA2388f6" as Address;
const ROUTER = "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3" as Address;
const CHAIN_ID = 11155111;

interface Context {
  to: Address;
  value: bigint;
  chainId: number;
  router: Address;
  msgSender: Address;
}

const CONTEXT: Context = {
  to: ROUTER,
  value: 0n,
  chainId: CHAIN_ID,
  router: ROUTER,
  msgSender: AGENT,
};

interface CommandSpec {
  type: number;
  params: readonly unknown[];
}

interface CanonicalCommand {
  commandName: string;
  commandType: number;
  params: Record<string, unknown>;
  recipient?: string;
  resolvedRecipient?: string;
}

interface CanonicalCall {
  deadline: string;
  value: string;
  to: string;
  chainId: number;
  commands: CanonicalCommand[];
  effectiveFinalRecipient?: string;
}

type Attempt<T> = { ok: true; value: T } | { ok: false; error: string };

function attempt<T>(fn: () => T): Attempt<T> {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function isAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

function normalize(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") {
    return isAddress(value) ? value.toLowerCase() : value;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return value;
  }
  if (Array.isArray(value)) return value.map(normalize);
  if (value !== null && typeof value === "object") {
    const candidate = value as { type?: unknown; hex?: unknown };
    if (candidate.type === "BigNumber" && typeof candidate.hex === "string") {
      return BigInt(candidate.hex).toString();
    }
    if (typeof (value as { toString?: unknown }).toString === "function" &&
        !("tokenIn" in (value as Record<string, unknown>)) &&
        !("name" in (value as Record<string, unknown>))) {
      const text = String(value);
      if (/^\d+$/.test(text)) return text;
    }
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, normalize(item)]),
    );
  }
  return value;
}

function paramsRecord(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) {
    return Object.fromEntries(
      value.map((entry) => {
        const item = entry as { name: string; value: unknown };
        return [item.name, normalize(item.value)];
      }),
    );
  }
  if (value instanceof Map) {
    return Object.fromEntries(
      [...value.entries()].map(([key, item]) => [key, normalize(item)]),
    );
  }
  throw new Error("command params are neither an SDK list nor our Map");
}

function withRecipient(
  commandName: string,
  commandType: number,
  params: Record<string, unknown>,
  ctx: Context,
): CanonicalCommand {
  const raw = params.recipient;
  if (typeof raw !== "string") {
    return { commandName, commandType, params };
  }
  const resolved = resolveRecipient(raw as Address, ctx.router, ctx.msgSender);
  return {
    commandName,
    commandType,
    params,
    recipient: raw.toLowerCase(),
    resolvedRecipient: resolved.toLowerCase(),
  };
}

function sdkDecode(cd: Hex, ctx: Context): CanonicalCall {
  const call = sdk.CommandParser.parseCalldata(
    cd,
    sdk.UniversalRouterVersion.V2_1_2,
  );
  const tx = sdk.CommandParser.INTERFACE.parseTransaction({ data: cd });
  const commands = call.commands.map((command) =>
    withRecipient(
      command.commandName,
      command.commandType,
      paramsRecord(command.params),
      ctx,
    ),
  );
  const last = commands[commands.length - 1];
  return {
    deadline: BigInt(tx.args.deadline.toString()).toString(),
    value: ctx.value.toString(),
    to: ctx.to.toLowerCase(),
    chainId: ctx.chainId,
    commands,
    ...(last?.resolvedRecipient !== undefined
      ? { effectiveFinalRecipient: last.resolvedRecipient }
      : {}),
  };
}

function oursDecode(cd: Hex, ctx: Context): CanonicalCall {
  const parsed = parseUniversalRouterCall(cd);
  for (const command of parsed.commands) {
    if (command.name.startsWith("UNKNOWN_")) {
      throw new Error(`unknown command ${command.name}`);
    }
  }
  const commands = parsed.commands.map((command) =>
    withRecipient(
      command.name,
      command.type,
      paramsRecord(command.params),
      ctx,
    ),
  );
  const last = commands[commands.length - 1];
  return {
    deadline: parsed.deadline.toString(),
    value: ctx.value.toString(),
    to: ctx.to.toLowerCase(),
    chainId: ctx.chainId,
    commands,
    ...(last?.resolvedRecipient !== undefined
      ? { effectiveFinalRecipient: last.resolvedRecipient }
      : {}),
  };
}

let compared = 0;

function assertParity(label: string, cd: Hex, expectation: "valid" | "reject"): void {
  const ref = attempt(() => sdkDecode(cd, CONTEXT));
  const ours = attempt(() => oursDecode(cd, CONTEXT));

  if (expectation === "reject") {
    expect(ref.ok, `${label}: reference decoder must reject`).toBe(false);
    expect(ours.ok, `${label}: runtime decoder must reject too`).toBe(false);
    compared += 1;
    return;
  }

  expect(ours.ok, `${label}: runtime decoder rejected: ${ours.ok ? "" : ours.error}`).toBe(
    true,
  );
  expect(ref.ok, `${label}: reference decoder rejected: ${ref.ok ? "" : ref.error}`).toBe(
    true,
  );
  if (!ours.ok || !ref.ok) return;

  // Explicit field checks so a mismatch names the exact field.
  expect(ours.value.commands.length, `${label}: command count`).toBe(
    ref.value.commands.length,
  );
  for (let i = 0; i < ref.value.commands.length; i += 1) {
    const a = ref.value.commands[i]!;
    const b = ours.value.commands[i]!;
    expect(b.commandName, `${label}: command[${i}] name/order`).toBe(a.commandName);
    expect(b.commandType, `${label}: command[${i}] type`).toBe(a.commandType);
    expect(b.recipient, `${label}: command[${i}] raw recipient`).toBe(a.recipient);
    expect(b.resolvedRecipient, `${label}: command[${i}] resolved recipient`).toBe(
      a.resolvedRecipient,
    );
    expect(b.params.amountIn, `${label}: command[${i}] amountIn`).toEqual(
      a.params.amountIn,
    );
    expect(b.params.amountOutMin, `${label}: command[${i}] amountOutMin`).toEqual(
      a.params.amountOutMin,
    );
    expect(b.params.path, `${label}: command[${i}] path + fees`).toEqual(a.params.path);
    expect(
      b.params.minHopPriceX36,
      `${label}: command[${i}] minHopPriceX36`,
    ).toEqual(a.params.minHopPriceX36);
    // Every remaining decoded field must also match exactly.
    expect(b.params, `${label}: command[${i}] all params`).toEqual(a.params);
  }
  expect(ours.value.effectiveFinalRecipient, `${label}: effective recipient`).toBe(
    ref.value.effectiveFinalRecipient,
  );
  expect(ours.value.deadline, `${label}: deadline`).toBe(ref.value.deadline);
  expect(ours.value.value, `${label}: value`).toBe(ref.value.value);
  expect(ours.value.to, `${label}: to`).toBe(ref.value.to);
  expect(ours.value.chainId, `${label}: chainId`).toBe(ref.value.chainId);
  expect(ours.value, `${label}: full canonical call`).toEqual(ref.value);
  compared += 1;
}

function buildCalldata(commands: readonly CommandSpec[], deadline = 1_900_000_000n): Hex {
  const planner = new sdk.RoutePlanner();
  for (const command of commands) {
    planner.addCommand(
      command.type,
      command.params as unknown[],
      false,
      sdk.UniversalRouterVersion.V2_1_2,
    );
  }
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [planner.commands as Hex, planner.inputs as Hex[], deadline],
  });
}

function pathFor(tokens: readonly Address[], fees: readonly number[]): Hex {
  if (tokens.length < 2) throw new Error("path needs two tokens");
  let body = tokens[0]!.slice(2);
  for (let i = 0; i < fees.length; i += 1) {
    body += fees[i]!.toString(16).padStart(6, "0");
    body += tokens[i + 1]!.slice(2);
  }
  return `0x${body}` as Hex;
}

const v3ExactIn = (
  recipient: Address,
  amountIn: bigint,
  amountOutMin: bigint,
  path: Hex,
  floors: bigint[],
): CommandSpec => ({
  type: sdk.CommandType.V3_SWAP_EXACT_IN,
  params: [recipient, amountIn, amountOutMin, path, true, floors],
});

const v3ExactOut = (
  recipient: Address,
  amountOut: bigint,
  amountInMax: bigint,
  path: Hex,
  floors: bigint[],
): CommandSpec => ({
  type: sdk.CommandType.V3_SWAP_EXACT_OUT,
  params: [recipient, amountOut, amountInMax, path, true, floors],
});

const v2ExactIn = (
  recipient: Address,
  amountIn: bigint,
  amountOutMin: bigint,
  tokens: Address[],
  floors: bigint[],
): CommandSpec => ({
  type: sdk.CommandType.V2_SWAP_EXACT_IN,
  params: [recipient, amountIn, amountOutMin, tokens, true, floors],
});

const v2ExactOut = (
  recipient: Address,
  amountOut: bigint,
  amountInMax: bigint,
  tokens: Address[],
  floors: bigint[],
): CommandSpec => ({
  type: sdk.CommandType.V2_SWAP_EXACT_OUT,
  params: [recipient, amountOut, amountInMax, tokens, true, floors],
});

function syntheticCases(): { label: string; calldata: Hex; expectation: "valid" | "reject" }[] {
  const twoHop = [USDC, TOKEN_A, WETH];
  const threeHop = [USDC, TOKEN_A, TOKEN_B, WETH];
  const twoHopPath = pathFor(twoHop, [100, 3000]);
  const threeHopPath = pathFor(threeHop, [100, 500, 3000]);
  const singlePath = pathFor([USDC, WETH], [100]);

  const valid: { label: string; calldata: Hex; expectation: "valid" }[] = [
    {
      label: "synthetic V3 exact-in 2 hops",
      calldata: buildCalldata([
        v3ExactIn(RECIPIENT, 1_000_000n, 21_000_000_000n, twoHopPath, [7n, 11n]),
      ]),
      expectation: "valid",
    },
    {
      label: "synthetic V3 exact-in 3 hops",
      calldata: buildCalldata([
        v3ExactIn(RECIPIENT, 1_000_000n, 21_000_000_000n, threeHopPath, [7n, 11n, 13n]),
      ]),
      expectation: "valid",
    },
    {
      label: "V3_SWAP_EXACT_OUT",
      calldata: buildCalldata([
        v3ExactOut(RECIPIENT, 21_000_000_000n, 1_100_000n, singlePath, [17n]),
      ]),
      expectation: "valid",
    },
    {
      label: "V2_SWAP_EXACT_IN with minHopPriceX36",
      calldata: buildCalldata([
        v2ExactIn(RECIPIENT, 1_000_000n, 21_000_000_000n, [USDC, WETH], [19n]),
      ]),
      expectation: "valid",
    },
    {
      label: "V2_SWAP_EXACT_OUT with minHopPriceX36",
      calldata: buildCalldata([
        v2ExactOut(RECIPIENT, 21_000_000_000n, 1_100_000n, [USDC, WETH], [19n]),
      ]),
      expectation: "valid",
    },
    {
      label: "sentinel recipient MSG_SENDER",
      calldata: buildCalldata([
        v3ExactIn(MSG_SENDER as Address, 1_000_000n, 21_000_000_000n, singlePath, [17n]),
      ]),
      expectation: "valid",
    },
    {
      label: "sentinel recipient ADDRESS_THIS",
      calldata: buildCalldata([
        v3ExactIn(ADDRESS_THIS as Address, 1_000_000n, 21_000_000_000n, singlePath, [17n]),
      ]),
      expectation: "valid",
    },
    {
      label: "CONTRACT_BALANCE amount sentinel",
      calldata: buildCalldata([
        v3ExactIn(RECIPIENT, CONTRACT_BALANCE, 21_000_000_000n, singlePath, [17n]),
      ]),
      expectation: "valid",
    },
    {
      label: "swap then SWEEP + TRANSFER + UNWRAP_WETH",
      calldata: buildCalldata([
        v3ExactIn(ADDRESS_THIS as Address, 1_000_000n, 21_000_000_000n, singlePath, [17n]),
        { type: sdk.CommandType.SWEEP, params: [WETH, RECIPIENT, 0n] },
        { type: sdk.CommandType.TRANSFER, params: [USDC, RECIPIENT, 1n] },
        { type: sdk.CommandType.UNWRAP_WETH, params: [RECIPIENT, 0n] },
      ]),
      expectation: "valid",
    },
  ];

  const swapped = buildCalldata([
    v3ExactIn(RECIPIENT, 1_000_000n, 21_000_000_000n, singlePath, [17n]),
  ]);
  const malformed = [
    { label: "truncated execute envelope", calldata: "0x3593564c" as Hex },
    { label: "garbage bytes", calldata: "0xdeadbeef" as Hex },
    {
      label: "truncated V3 input",
      calldata: `${swapped.slice(0, swapped.length - 64)}` as Hex,
    },
    {
      label: "unknown command byte",
      calldata: encodeFunctionData({
        abi: EXECUTE_ABI,
        functionName: "execute",
        args: ["0x7f" as Hex, ["0x" as Hex], 1_900_000_000n],
      }),
    },
  ].map((item) => ({ ...item, expectation: "reject" as const }));

  return [...valid, ...malformed];
}

function fuzzCases(count: number): { label: string; calldata: Hex }[] {
  // Deterministic LCG so failures are reproducible across machines.
  let state = 0x5eed1234;
  const random = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const between = (min: number, max: number): number =>
    min + Math.floor(random() * (max - min + 1));

  const tokens = [USDC, WETH, TOKEN_A, TOKEN_B];
  const recipients = [RECIPIENT, AGENT, MSG_SENDER as Address, ADDRESS_THIS as Address];
  const feeTiers = [100, 500, 3000, 10000];
  const cases: { label: string; calldata: Hex }[] = [];

  for (let i = 0; i < count; i += 1) {
    const hopCount = between(1, 3);
    const sequence: Address[] = [pick(tokens)];
    const fees: number[] = [];
    for (let hop = 0; hop < hopCount; hop += 1) {
      let next = pick(tokens);
      if (next === sequence[sequence.length - 1]) next = tokens[(tokens.indexOf(next) + 1) % tokens.length]!;
      sequence.push(next);
      fees.push(pick(feeTiers));
    }
    const floors = Array.from({ length: hopCount }, () =>
      BigInt(between(1, 1_000_000_000)),
    );
    const amount = BigInt(between(1, 1_000_000_000));
    const minOut = BigInt(between(1, 1_000_000_000));
    const recipient = pick(recipients);
    const commands: CommandSpec[] = [];

    switch (between(0, 4)) {
      case 0:
        commands.push(v3ExactIn(recipient, amount, minOut, pathFor(sequence, fees), floors));
        break;
      case 1:
        commands.push(v3ExactOut(recipient, minOut, amount, pathFor(sequence, fees), floors));
        break;
      case 2:
        commands.push(v2ExactIn(recipient, amount, minOut, sequence, floors));
        break;
      case 3:
        commands.push(v2ExactOut(recipient, minOut, amount, sequence, floors));
        break;
      default:
        commands.push(v3ExactIn(recipient, amount, minOut, pathFor(sequence, fees), floors));
        if (random() > 0.5) {
          commands.push({ type: sdk.CommandType.SWEEP, params: [WETH, pick(recipients), 0n] });
        }
        if (random() > 0.5) {
          commands.push({ type: sdk.CommandType.TRANSFER, params: [USDC, pick(recipients), 0n] });
        }
        break;
    }

    cases.push({
      label: `fuzz #${i + 1}`,
      calldata: buildCalldata(commands, BigInt(between(1_800_000_000, 2_000_000_000))),
    });
  }
  return cases;
}

describe("canonical decoder parity vs @uniswap/universal-router-sdk (Node-only)", () => {
  it("matches field-for-field on the mandatory corpus", () => {
    const corpus: { label: string; calldata: Hex; expectation: "valid" | "reject" }[] = [
      {
        label: "real captured RAW API payload (minHopPriceX36 == [])",
        calldata: evidence.patch2b.hardening.rawCalldata,
        expectation: "valid",
      },
      {
        label: "real captured HARDENED payload (non-empty floors)",
        calldata: evidence.patch2b.hardening.hardenedCalldata,
        expectation: "valid",
      },
      ...evidence.patch2b.stageC.attacks.map((attack) => ({
        label: `tampered attack: ${attack.id}`,
        calldata: attack.tamperedCalldata,
        expectation: "valid" as const,
      })),
      ...syntheticCases(),
    ];

    for (const item of corpus) {
      assertParity(item.label, item.calldata, item.expectation);
    }

    console.log(`parity corpus: ${corpus.length} cases, 0 mismatches`);
  });

  it("re-establishes the finding with both decoders on the raw API response", () => {
    const raw = evidence.patch2b.hardening.rawCalldata;
    const reference = sdk.CommandParser.parseCalldata(
      raw,
      sdk.UniversalRouterVersion.V2_1_2,
    );
    const ours = parseUniversalRouterCall(raw);
    const refFloors = reference.commands.find(
      (command) => command.commandName === "V3_SWAP_EXACT_IN",
    )?.params.find((param) => param.name === "minHopPriceX36")?.value as unknown[];
    const ourFloors = ours.commands.find(
      (command) => command.name === "V3_SWAP_EXACT_IN",
    )?.params.get("minHopPriceX36") as unknown[];

    expect(refFloors).toEqual([]);
    expect(ourFloors).toEqual([]);
    console.log("finding check: SDK minHopPriceX36=[] and runtime minHopPriceX36=[]");
  });

  it("matches on >= 200 deterministic generated valid payloads", () => {
    const fuzz = fuzzCases(240);
    for (const item of fuzz) {
      assertParity(item.label, item.calldata, "valid");
    }
    console.log(`parity fuzz: ${fuzz.length} payloads, 0 mismatches`);
  });

  it("reports the total differential comparisons", () => {
    expect(compared).toBeGreaterThanOrEqual(200);
    console.log(`parity total: ${compared} comparisons, 0 mismatches`);
  });
});
