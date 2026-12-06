import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import type { Mandate, ReasonCode } from "../types.js";
import { parseUniversalRouterCall } from "./commands.js";

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const V3_EXACT_IN_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "bytes" },
  { type: "bool" },
  { type: "uint256[]" },
] as const;

export const ONE_X36 = 10n ** 36n;

export interface HardenedHop {
  tokenIn: Address;
  tokenOut: Address;
  fee: number;
}

export interface SequentialQuoteParams {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  fee: number;
}

/** QuoterV2 callback used to derive intermediate-hop prices. */
export type SequentialQuoter = (
  params: SequentialQuoteParams,
) => Promise<bigint>;

export interface FieldDiff {
  commandIndex: number;
  command: string;
  field: string;
  before: string;
  after: string;
}

export type HardenResult =
  | {
      ok: true;
      calldata: Hex;
      /** Floors for the first V3 swap, in path order. */
      floors: bigint[];
      hopCount: number;
      amountOutMin: bigint;
      /** Only `minHopPriceX36` entries are expected here. */
      changedFields: FieldDiff[];
    }
  | {
      ok: false;
      code: ReasonCode;
      details: string;
      changedFields: FieldDiff[];
    };

interface RawOuter {
  commands: Hex;
  inputs: readonly Hex[];
  deadline: bigint;
}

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

function decodeOuter(calldata: Hex): RawOuter {
  const decoded = decodeFunctionData({ abi: EXECUTE_ABI, data: calldata });
  const [commands, inputs, deadline] = decoded.args as unknown as [
    Hex,
    readonly Hex[],
    bigint,
  ];
  return { commands, inputs, deadline };
}

function feeHex(fee: number): string {
  if (!Number.isInteger(fee) || fee < 0 || fee > 0xffffff) {
    throw new Error(`invalid V3 fee ${fee}`);
  }
  return fee.toString(16).padStart(6, "0");
}

/** Re-encode the canonical packed V3 path from parsed hops. */
export function encodeV3Path(hops: readonly HardenedHop[]): Hex {
  if (hops.length === 0) throw new Error("V3 path must contain at least one hop");
  let body = `${hops[0]!.tokenIn.slice(2)}${feeHex(hops[0]!.fee)}${hops[0]!.tokenOut.slice(2)}`;
  for (let i = 1; i < hops.length; i += 1) {
    body += `${feeHex(hops[i]!.fee)}${hops[i]!.tokenOut.slice(2)}`;
  }
  return `0x${body}` as Hex;
}

export interface V3ExactInInput {
  recipient: Address;
  amountIn: bigint;
  amountOutMin: bigint;
  path: readonly HardenedHop[];
  payerIsUser: boolean;
  minHopPriceX36: readonly bigint[];
}

export function encodeV3ExactInInput(input: V3ExactInInput): Hex {
  return encodeAbiParameters(V3_EXACT_IN_ABI, [
    input.recipient,
    input.amountIn,
    input.amountOutMin,
    encodeV3Path(input.path),
    input.payerIsUser,
    [...input.minHopPriceX36],
  ]);
}

/** Exact single-hop floor per PATCH #2b: floor(minOut * 1e36 / amountIn). */
export function singleHopFloor(
  minAmountOut: bigint,
  amountIn: bigint,
): bigint {
  if (amountIn <= 0n) throw new Error("amountIn must be positive");
  return (minAmountOut * ONE_X36) / amountIn;
}

/**
 * Derive one floor per hop.
 *
 * Single-hop: `floor = minAmountOut * 1e36 / amountIn` (exact BigInt floor).
 * Multi-hop: sequential QuoterV2 quotes supply the intermediate in/out; the
 * final hop uses the mandate floor against the quoted final-hop input. If a
 * hop cannot be quoted, the result fails closed.
 */
export async function deriveHopFloors(input: {
  hops: readonly HardenedHop[];
  amountIn: bigint;
  minAmountOut: bigint;
  quoter?: SequentialQuoter;
}): Promise<{ ok: true; floors: bigint[] } | { ok: false; details: string }> {
  const { hops, amountIn, minAmountOut, quoter } = input;
  if (hops.length === 0) return { ok: false, details: "empty V3 path" };
  if (amountIn <= 0n) return { ok: false, details: "amountIn is zero" };

  if (hops.length === 1) {
    const floor = singleHopFloor(minAmountOut, amountIn);
    return floor > 0n
      ? { ok: true, floors: [floor] }
      : { ok: false, details: "derived floor is zero" };
  }

  if (quoter === undefined) {
    return {
      ok: false,
      details: "multi-hop floors require sequential QuoterV2 quotes",
    };
  }

  const floors: bigint[] = [];
  let hopInput = amountIn;
  for (let i = 0; i < hops.length - 1; i += 1) {
    const hop = hops[i]!;
    let hopOutput: bigint;
    try {
      hopOutput = await quoter({
        tokenIn: hop.tokenIn,
        tokenOut: hop.tokenOut,
        amountIn: hopInput,
        fee: hop.fee,
      });
    } catch (error) {
      return {
        ok: false,
        details: `hop ${i} quote failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
    if (hopOutput <= 0n) {
      return { ok: false, details: `hop ${i} quote returned zero output` };
    }
    const floor = (hopOutput * ONE_X36) / hopInput;
    if (floor <= 0n) {
      return { ok: false, details: `hop ${i} derived floor is zero` };
    }
    floors.push(floor);
    hopInput = hopOutput;
  }

  const finalFloor = (minAmountOut * ONE_X36) / hopInput;
  if (finalFloor <= 0n) {
    return { ok: false, details: "final-hop derived floor is zero" };
  }
  floors.push(finalFloor);
  return { ok: true, floors };
}

function normalize(value: unknown): string {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") return value.toString();
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `[${value.map(normalize).join(",")}]`;
  if (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { toString?: unknown }).toString === "function"
  ) {
    const text = String(value);
    if (/^\d+$/.test(text)) return text;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${key}:${normalize(item)}`);
    return `{${entries.join(",")}}`;
  }
  return String(value);
}

interface DecodedCommandFields {
  name: string;
  type: number;
  fields: Record<string, unknown>;
}

function decodedFields(calldata: Hex): {
  deadline: bigint;
  commands: DecodedCommandFields[];
} {
  const parsed = parseUniversalRouterCall(calldata);
  return {
    deadline: parsed.deadline,
    commands: parsed.commands.map((command) => {
      const fields: Record<string, unknown> = {};
      for (const [key, value] of command.params) {
        if (key !== "minHopPriceX36") fields[key] = value;
      }
      return { name: command.name, type: command.type, fields };
    }),
  };
}

function compareExceptFloors(
  raw: Hex,
  hardened: Hex,
): { ok: true; changedFields: FieldDiff[] } | { ok: false; details: string } {
  const before = decodedFields(raw);
  const after = decodedFields(hardened);

  if (before.deadline !== after.deadline) {
    return {
      ok: false,
      details: `deadline changed: ${before.deadline} -> ${after.deadline}`,
    };
  }
  if (before.commands.length !== after.commands.length) {
    return {
      ok: false,
      details: `command count changed: ${before.commands.length} -> ${after.commands.length}`,
    };
  }

  const changedFields: FieldDiff[] = [];
  for (let i = 0; i < before.commands.length; i += 1) {
    const a = before.commands[i]!;
    const b = after.commands[i]!;
    if (a.name !== b.name || a.type !== b.type) {
      return {
        ok: false,
        details: `command[${i}] changed: ${a.name} -> ${b.name}`,
      };
    }
    const keys = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)]);
    for (const key of keys) {
      const av = normalize(a.fields[key]);
      const bv = normalize(b.fields[key]);
      if (av !== bv) {
        return {
          ok: false,
          details: `command[${i}] ${a.name}.${key} changed: ${av} -> ${bv}`,
        };
      }
    }
  }

  const rawParsed = parseUniversalRouterCall(raw);
  const hardenedParsed = parseUniversalRouterCall(hardened);
  for (let i = 0; i < rawParsed.commands.length; i += 1) {
    const a = rawParsed.commands[i]!;
    if (a.name !== "V3_SWAP_EXACT_IN") continue;
    const beforeFloors = normalize(a.params.get("minHopPriceX36"));
    const afterFloors = normalize(
      hardenedParsed.commands[i]!.params.get("minHopPriceX36"),
    );
    if (beforeFloors !== afterFloors) {
      changedFields.push({
        commandIndex: i,
        command: a.name,
        field: "minHopPriceX36",
        before: beforeFloors,
        after: afterFloors,
      });
    }
  }
  return { ok: true, changedFields };
}

/**
 * PATCH #2b calldata hardening.
 *
 * Rebuilds the SAME command sequence and preserves every field byte-identical
 * except `minHopPriceX36` on each V3 exact-in command. The raw outer `commands`
 * bytes are reused unchanged; non-V3 inputs are passed through untouched.
 */
export async function hardenCalldata(
  rawCalldata: Hex,
  options: {
    mandate: Mandate;
    quoter?: SequentialQuoter;
  },
): Promise<HardenResult> {
  let outer: RawOuter;
  try {
    outer = decodeOuter(rawCalldata);
  } catch (error) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: `execute() envelope decode failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      changedFields: [],
    };
  }

  let parsed: ReturnType<typeof parseUniversalRouterCall>;
  try {
    parsed = parseUniversalRouterCall(rawCalldata);
  } catch (error) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: `UR 2.1.2 parse failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      changedFields: [],
    };
  }

  const newInputs: Hex[] = [];
  let firstFloors: bigint[] = [];
  let firstHopCount = 0;
  let firstAmountOutMin = 0n;

  for (let i = 0; i < parsed.commands.length; i += 1) {
    const command = parsed.commands[i]!;
    const originalInput = outer.inputs[i];
    if (originalInput === undefined) {
      return {
        ok: false,
        code: "DECODE_FAILED",
        details: `missing input for command[${i}] ${command.name}`,
        changedFields: [],
      };
    }

    if (command.name !== "V3_SWAP_EXACT_IN") {
      newInputs.push(originalInput);
      continue;
    }

    const params = command.params;
    const recipient = params.get("recipient") as Address | undefined;
    const rawAmountIn = params.get("amountIn");
    const rawAmountOutMin = params.get("amountOutMin");
    const payerIsUser = params.get("payerIsUser") as boolean | undefined;
    const hops = params.get("path") as
      | readonly { tokenIn: Address; tokenOut: Address; fee: number }[]
      | undefined;

    if (
      recipient === undefined ||
      rawAmountIn === undefined ||
      rawAmountOutMin === undefined ||
      payerIsUser === undefined ||
      hops === undefined ||
      hops.length === 0
    ) {
      return {
        ok: false,
        code: "DECODE_FAILED",
        details: `command[${i}] V3_SWAP_EXACT_IN is missing required fields`,
        changedFields: [],
      };
    }

    let amountIn: bigint;
    let amountOutMin: bigint;
    try {
      amountIn = toBigInt(rawAmountIn, "amountIn");
      amountOutMin = toBigInt(rawAmountOutMin, "amountOutMin");
    } catch (error) {
      return {
        ok: false,
        code: "DECODE_FAILED",
        details: `command[${i}] ${error instanceof Error ? error.message : String(error)}`,
        changedFields: [],
      };
    }

    if (amountOutMin < options.mandate.minAmountOut) {
      return {
        ok: false,
        code: "BELOW_MIN_OUT",
        details: `raw amountOutMin ${amountOutMin} < mandate minAmountOut ${options.mandate.minAmountOut}; re-request /v1/swap with mandate slippage`,
        changedFields: [],
      };
    }

    const floorResult = await deriveHopFloors({
      hops,
      amountIn,
      minAmountOut: options.mandate.minAmountOut,
      ...(options.quoter !== undefined ? { quoter: options.quoter } : {}),
    });
    if (!floorResult.ok) {
      return {
        ok: false,
        code: "SLIPPAGE_FIELD_MISSING",
        details: floorResult.details,
        changedFields: [],
      };
    }
    if (floorResult.floors.length !== hops.length) {
      return {
        ok: false,
        code: "SLIPPAGE_FLOOR_TAMPERED",
        details: `derived ${floorResult.floors.length} floors for ${hops.length} hops`,
        changedFields: [],
      };
    }
    if (floorResult.floors.some((floor) => floor <= 0n)) {
      return {
        ok: false,
        code: "SLIPPAGE_FLOOR_TAMPERED",
        details: "derived floor is zero",
        changedFields: [],
      };
    }

    newInputs.push(
      encodeV3ExactInInput({
        recipient,
        amountIn,
        amountOutMin,
        path: hops,
        payerIsUser,
        minHopPriceX36: floorResult.floors,
      }),
    );

    if (firstFloors.length === 0) {
      firstFloors = floorResult.floors;
      firstHopCount = hops.length;
      firstAmountOutMin = amountOutMin;
    }
  }

  const hardened = encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [outer.commands, newInputs, outer.deadline],
  });

  const comparison = compareExceptFloors(rawCalldata, hardened);
  if (!comparison.ok) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: `round-trip invariant failed: ${comparison.details}`,
      changedFields: [],
    };
  }

  return {
    ok: true,
    calldata: hardened,
    floors: firstFloors,
    hopCount: firstHopCount,
    amountOutMin: firstAmountOutMin,
    changedFields: comparison.changedFields,
  };
}
