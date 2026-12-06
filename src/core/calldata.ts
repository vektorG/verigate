import {
  decodeAbiParameters,
  decodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import {
  UNIVERSAL_ROUTER_2_1_2,
  V3_FEE_TIERS,
} from "../config.js";
import type {
  Mandate,
  ReasonCode,
  SwapIntent,
} from "../types.js";
import {
  CommandType,
  parseUniversalRouterCall,
} from "../uniswap/commands.js";

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

/** Legacy (UR 2.0) V3 exact-in tuple, used only to classify missing-field calldata. */
const LEGACY_V3_EXACT_IN_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "bytes" },
  { type: "bool" },
] as const;

export interface DecodedHop {
  tokenIn: Address;
  tokenOut: Address;
  fee: number;
}

export interface DecodedSwap {
  recipient: Address;
  amountIn: bigint;
  amountOutMin: bigint;
  tokenIn: Address;
  tokenOut: Address;
  path: DecodedHop[];
  /**
   * Per-hop minimum price floors (1e36 fixed point), UR 2.1.1+.
   * `undefined` or `[]` means the field was absent from the decoded result.
   */
  minHopPriceX36: bigint[] | undefined;
}

/**
 * Non-swap commands that are allowed only when their effective recipient is
 * the mandate recipient (R4). The recipient may still be a sentinel here; it is
 * resolved in `checkCalldataAgainstMandate` where the sender and router are
 * known.
 */
export interface DecodedTransferCommand {
  command: string;
  type: number;
  recipient: Address;
  amount?: bigint;
}

export interface DecodedCalldata {
  swaps: DecodedSwap[];
  deadline: bigint;
  commandTypes: number[];
  /** Every V3 hop fee tier, in path order (R6). */
  feeTiers: number[];
  /** SWEEP / TRANSFER / UNWRAP_WETH commands retained for R4 recipient checks. */
  transferCommands: DecodedTransferCommand[];
}

/** Universal Router 2.1.2 action sentinels. */
export const MSG_SENDER = "0x0000000000000000000000000000000000000001" as const;
export const ADDRESS_THIS = "0x0000000000000000000000000000000000000002" as const;
/** 2^255: "use the router's whole balance" amount sentinel. */
export const CONTRACT_BALANCE = 1n << 255n;

/**
 * R4 command allowlist. V3 exact-in is the only swap command permitted; the
 * three settlement commands are permitted only when their effective recipient
 * is the mandate recipient.
 */
export const ALLOWED_COMMANDS = [
  "V3_SWAP_EXACT_IN",
  "SWEEP",
  "TRANSFER",
  "UNWRAP_WETH",
] as const;

const ALLOWED_COMMAND_SET = new Set<string>(ALLOWED_COMMANDS);
const TRANSFER_COMMANDS = new Set(["SWEEP", "TRANSFER", "UNWRAP_WETH"]);

export type DecodeResult =
  | { ok: true; data: DecodedCalldata }
  | { ok: false; code: ReasonCode; details: string };

export type SlippageResult =
  | { ok: true }
  | { ok: false; code: ReasonCode; details: string };

function errMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    return BigInt(value);
  }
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

type ParsedCommand = ReturnType<typeof parseUniversalRouterCall>["commands"][number];

function paramMap(command: ParsedCommand): Map<string, unknown> {
  return command.params;
}

function commandTypesOf(commands: Hex): number[] {
  const out: number[] = [];
  for (let i = 2; i < commands.length; i += 2) {
    out.push(Number.parseInt(commands.slice(i, i + 2), 16));
  }
  return out;
}

function extractSwap(command: ParsedCommand): DecodedSwap {
  const params = paramMap(command);
  const recipient = params.get("recipient");
  if (typeof recipient !== "string") {
    throw new Error("V3_SWAP_EXACT_IN missing recipient");
  }

  const rawPath = params.get("path");
  if (!Array.isArray(rawPath) || rawPath.length === 0) {
    throw new Error("V3_SWAP_EXACT_IN missing path");
  }

  const path: DecodedHop[] = rawPath.map((hop, index) => {
    const candidate = hop as { tokenIn?: unknown; tokenOut?: unknown; fee?: unknown };
    if (
      typeof candidate.tokenIn !== "string" ||
      typeof candidate.tokenOut !== "string" ||
      typeof candidate.fee !== "number"
    ) {
      throw new Error(`V3_SWAP_EXACT_IN invalid hop ${index}`);
    }
    return {
      tokenIn: candidate.tokenIn as Address,
      tokenOut: candidate.tokenOut as Address,
      fee: candidate.fee,
    };
  });

  const firstHop = path[0]!;
  const lastHop = path[path.length - 1]!;

  const rawFloors = params.get("minHopPriceX36");
  const floors =
    rawFloors === undefined
      ? undefined
      : Array.isArray(rawFloors)
        ? rawFloors.map((floor, index) =>
            toBigInt(floor, `minHopPriceX36[${index}]`),
          )
        : (() => {
            throw new Error("minHopPriceX36 is not an array");
          })();

  return {
    recipient: recipient as Address,
    amountIn: toBigInt(params.get("amountIn"), "amountIn"),
    amountOutMin: toBigInt(params.get("amountOutMin"), "amountOutMin"),
    tokenIn: firstHop.tokenIn,
    tokenOut: lastHop.tokenOut,
    path,
    minHopPriceX36: floors,
  };
}

/**
 * Decode Universal Router calldata and extract every field needed for mandate
 * verification.
 *
 * R2: the SDK parser is ALWAYS called with an explicit V2_1_2 version. Never
 * call `parseCalldata` without it: the default is V2_0 and silently omits the
 * minHopPriceX36 array.
 */
export function decodeCalldata(calldata: Hex): DecodeResult {
  let outer: { commands: Hex; inputs: readonly Hex[]; deadline: bigint };
  try {
    const decoded = decodeFunctionData({
      abi: EXECUTE_ABI,
      data: calldata,
    });
    const [commands, inputs, deadline] = decoded.args as unknown as [
      Hex,
      readonly Hex[],
      bigint,
    ];
    outer = { commands, inputs, deadline };
  } catch (error) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: `execute() envelope decode failed: ${errMessage(error)}`,
    };
  }

  const commandTypes = commandTypesOf(outer.commands);

  let call: ReturnType<typeof parseUniversalRouterCall>;
  try {
    // R2: the parsed command definitions always include minHopPriceX36 (UR 2.1.2).
    call = parseUniversalRouterCall(calldata);
  } catch (error) {
    // Distinguish "old 5-field V3 payload" from truly undecodable bytes. This
    // is a diagnostic decode of the inner V3 tuple only.
    const v3Indexes = commandTypes
      .map((type, index) =>
        type === CommandType.V3_SWAP_EXACT_IN ? index : -1,
      )
      .filter((index) => index >= 0);

    if (v3Indexes.length > 0) {
      const allLegacy = v3Indexes.every((index) => {
        const input = outer.inputs[index];
        if (input === undefined) return false;
        try {
          decodeAbiParameters(LEGACY_V3_EXACT_IN_ABI, input);
          return true;
        } catch {
          return false;
        }
      });
      if (allLegacy) {
        return {
          ok: false,
          code: "SLIPPAGE_FIELD_MISSING",
          details:
            "V3_SWAP_EXACT_IN decoded as the legacy 5-field tuple without minHopPriceX36",
        };
      }
    }

    return {
      ok: false,
      code: "DECODE_FAILED",
      details: `Universal Router 2.1.2 parse failed: ${errMessage(error)}`,
    };
  }

  // R4 runs before field extraction: an unknown or disallowed command must be
  // rejected even if a later V3 payload is malformed or missing floors.
  const swaps: DecodedSwap[] = [];
  const feeTiers: number[] = [];
  const transferCommands: DecodedTransferCommand[] = [];
  try {
    for (const command of call.commands) {
      const type = command.type;
      if (!ALLOWED_COMMAND_SET.has(command.name)) {
        return {
          ok: false,
          code: "UNALLOWED_COMMAND",
          details: `command ${command.name} (type 0x${type.toString(16)}) is not allowlisted`,
        };
      }

      if (type === CommandType.V3_SWAP_EXACT_IN) {
        const swap = extractSwap(command);
        if (
          swap.minHopPriceX36 === undefined ||
          swap.minHopPriceX36.length === 0
        ) {
          return {
            ok: false,
            code: "SLIPPAGE_FIELD_MISSING",
            details:
              "decoded V3_SWAP_EXACT_IN has no minHopPriceX36 per-hop floors",
          };
        }
        swaps.push(swap);
        for (const hop of swap.path) feeTiers.push(hop.fee);
        continue;
      }

      if (!TRANSFER_COMMANDS.has(command.name)) continue;

      const params = paramMap(command);
      const recipient = params.get("recipient");
      if (typeof recipient !== "string") {
        return {
          ok: false,
          code: "DECODE_FAILED",
          details: `${command.name} missing recipient`,
        };
      }
      const rawAmount =
        command.name === "TRANSFER"
          ? params.get("value")
          : params.get("amountMin");
      const amount =
        rawAmount === undefined
          ? undefined
          : toBigInt(rawAmount, `${command.name}.amount`);
      if (amount === CONTRACT_BALANCE) {
        return {
          ok: false,
          code: "UNALLOWED_COMMAND",
          details: `${command.name} uses the CONTRACT_BALANCE amount sentinel`,
        };
      }
      transferCommands.push({
        command: command.name,
        type,
        recipient: recipient as Address,
        ...(amount !== undefined ? { amount } : {}),
      });
    }
  } catch (error) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: `field extraction failed: ${errMessage(error)}`,
    };
  }

  if (swaps.length === 0) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: "calldata contains no V3_SWAP_EXACT_IN command to verify",
    };
  }

  return {
    ok: true,
    data: {
      swaps,
      deadline: outer.deadline,
      commandTypes,
      feeTiers,
      transferCommands,
    },
  };
}

export type CalldataCheckResult =
  | { ok: true }
  | { ok: false; code: ReasonCode; details: string };

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * R4 sentinel resolution. `MSG_SENDER` is the transaction sender (the agent);
 * `ADDRESS_THIS` is the Universal Router. Anything else is a literal address.
 */
export function resolveRecipient(
  raw: Address,
  router: Address,
  msgSender: Address,
): Address {
  const lower = raw.toLowerCase();
  if (lower === MSG_SENDER) return msgSender;
  if (lower === ADDRESS_THIS) return router;
  return raw;
}

/**
 * R4/R6/R7/R8: verify every decoded command and field against the mandate.
 * The target router is carried by the intent (calldata itself is router-bound
 * by the transaction's `to` field, which is injected here).
 *
 * `msgSender` is the transaction sender used for `MSG_SENDER` resolution. It
 * defaults to the mandate agent, which is the only account allowed to act.
 */
export function checkCalldataAgainstMandate(
  data: DecodedCalldata,
  mandate: Mandate,
  intent: SwapIntent,
  now: bigint,
  msgSender: Address = mandate.agent,
  allowedFeeTiers: readonly number[] = V3_FEE_TIERS,
): CalldataCheckResult {
  const router = intent.router;
  const resolvedRecipient = (raw: Address): Address =>
    resolveRecipient(raw, router, msgSender);

  for (const [index, swap] of data.swaps.entries()) {
    if (!sameAddress(resolvedRecipient(swap.recipient), mandate.recipient)) {
      return {
        ok: false,
        code: "UNALLOWED_RECIPIENT",
        details: `swap[${index}] effective recipient ${resolvedRecipient(swap.recipient)} != mandate recipient ${mandate.recipient}`,
      };
    }

    if (swap.amountIn === CONTRACT_BALANCE) {
      return {
        ok: false,
        code: "UNALLOWED_COMMAND",
        details: `swap[${index}] amountIn uses the CONTRACT_BALANCE sentinel`,
      };
    }

    if (swap.amountIn > mandate.maxAmountIn) {
      return {
        ok: false,
        code: "EXCEEDS_MAX_IN",
        details: `swap[${index}] amountIn ${swap.amountIn} > mandate maxAmountIn ${mandate.maxAmountIn}`,
      };
    }

    if (swap.amountOutMin === CONTRACT_BALANCE) {
      return {
        ok: false,
        code: "UNALLOWED_COMMAND",
        details: `swap[${index}] amountOutMin uses the CONTRACT_BALANCE sentinel`,
      };
    }

    if (swap.amountOutMin < mandate.minAmountOut) {
      return {
        ok: false,
        code: "BELOW_MIN_OUT",
        details: `swap[${index}] amountOutMin ${swap.amountOutMin} < mandate minAmountOut ${mandate.minAmountOut}`,
      };
    }

    if (
      !sameAddress(swap.tokenIn, mandate.tokenIn) ||
      !sameAddress(swap.tokenOut, mandate.tokenOut)
    ) {
      return {
        ok: false,
        code: "UNALLOWED_TOKEN",
        details: `swap[${index}] path ${swap.tokenIn}->${swap.tokenOut} != mandate ${mandate.tokenIn}->${mandate.tokenOut}`,
      };
    }
  }

  // R4: settlement commands may only pay the mandate recipient.
  for (const [index, command] of data.transferCommands.entries()) {
    const recipient = resolvedRecipient(command.recipient);
    if (!sameAddress(recipient, mandate.recipient)) {
      return {
        ok: false,
        code: "UNALLOWED_RECIPIENT",
        details: `command[${index}] ${command.command} effective recipient ${recipient} != mandate recipient ${mandate.recipient}`,
      };
    }
  }

  // R6: every V3 hop must use an allowlisted fee tier.
  for (const fee of data.feeTiers) {
    if (!allowedFeeTiers.includes(fee)) {
      return {
        ok: false,
        code: "UNALLOWED_FEE_TIER",
        details: `V3 hop fee ${fee} not in allowlist [${allowedFeeTiers.join(", ")}]`,
      };
    }
  }

  if (!sameAddress(intent.router, mandate.allowedRouter)) {
    return {
      ok: false,
      code: "UNALLOWED_ROUTER",
      details: `target router ${intent.router} != mandate allowedRouter ${mandate.allowedRouter}`,
    };
  }

  // R5: the router itself is pinned to the configured 2.1.2 deployment.
  if (!sameAddress(intent.router, UNIVERSAL_ROUTER_2_1_2)) {
    return {
      ok: false,
      code: "UNALLOWED_ROUTER",
      details: `target router ${intent.router} != UR 2.1.2 ${UNIVERSAL_ROUTER_2_1_2}`,
    };
  }

  if (data.deadline > mandate.deadline) {
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      details: `execute deadline ${data.deadline} > mandate deadline ${mandate.deadline}`,
    };
  }

  if (data.deadline <= now) {
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      details: `execute deadline ${data.deadline} <= now ${now}`,
    };
  }

  return { ok: true };
}

/**
 * R3: every hop floor must be present and no weaker than the mandate's
 * minAmountOut. Floors are 1e36-scaled raw tokenOut/tokenIn prices; the
 * product over hops implies the minimum final output for an exact-in swap.
 */
export function checkSlippageFloors(
  swap: DecodedSwap,
  mandateMinAmountOut: bigint,
): SlippageResult {
  const floors = swap.minHopPriceX36;
  if (floors === undefined || floors.length === 0) {
    return {
      ok: false,
      code: "SLIPPAGE_FIELD_MISSING",
      details: "minHopPriceX36 absent from decoded swap",
    };
  }

  if (floors.length !== swap.path.length) {
    return {
      ok: false,
      code: "SLIPPAGE_FLOOR_TAMPERED",
      details: `minHopPriceX36 has ${floors.length} floors for ${swap.path.length} hops`,
    };
  }

  const ONE_X36 = 10n ** 36n;
  // The router checks `out * 1e36 / in >= floor` with integer division, which
  // is equivalent to `out >= ceil(floor * in / 1e36)`. Iterating the ceil is
  // the exact per-hop lower bound and avoids a 1-wei false positive when the
  // floor is the spec's exact BigInt floor (minOut * 1e36 / amountIn).
  let impliedMinOut = swap.amountIn;
  for (const floor of floors) {
    if (floor <= 0n) {
      return {
        ok: false,
        code: "SLIPPAGE_FLOOR_TAMPERED",
        details: "minHopPriceX36 contains a zero floor",
      };
    }
    impliedMinOut =
      (impliedMinOut * floor + ONE_X36 - 1n) / ONE_X36;
  }

  if (impliedMinOut < mandateMinAmountOut) {
    return {
      ok: false,
      code: "SLIPPAGE_FLOOR_TAMPERED",
      details: `per-hop floors imply ${impliedMinOut} < mandate minAmountOut ${mandateMinAmountOut}`,
    };
  }

  return { ok: true };
}
