import {
  decodeAbiParameters,
  decodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import type { ReasonCode } from "../types.js";
import {
  ADDRESS_THIS,
  CONTRACT_BALANCE,
  MSG_SENDER,
  resolveRecipient,
} from "../core/calldata.js";

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

/**
 * Universal Router 2.1.2 command enum, mirrored locally so the decoder has no
 * SDK / Node dependency and can run in the browser bundle.
 * Source: @uniswap/universal-router-sdk `CommandType`.
 */
export const CommandType = {
  V3_SWAP_EXACT_IN: 0x00,
  V3_SWAP_EXACT_OUT: 0x01,
  PERMIT2_TRANSFER_FROM: 0x02,
  PERMIT2_PERMIT_BATCH: 0x03,
  SWEEP: 0x04,
  TRANSFER: 0x05,
  PAY_PORTION: 0x06,
  PAY_PORTION_FULL_PRECISION: 0x07,
  V2_SWAP_EXACT_IN: 0x08,
  V2_SWAP_EXACT_OUT: 0x09,
  PERMIT2_PERMIT: 0x0a,
  WRAP_ETH: 0x0b,
  UNWRAP_WETH: 0x0c,
  PERMIT2_TRANSFER_FROM_BATCH: 0x0d,
  BALANCE_CHECK_ERC20: 0x0e,
  V4_SWAP: 0x10,
  V3_POSITION_MANAGER_PERMIT: 0x11,
  V3_POSITION_MANAGER_CALL: 0x12,
  V4_INITIALIZE_POOL: 0x13,
  V4_POSITION_MANAGER_CALL: 0x14,
  EXECUTE_SUB_PLAN: 0x21,
  ACROSS_V4_DEPOSIT_V3: 0x40,
} as const;

const COMMAND_NAMES = new Map<number, string>(
  Object.entries(CommandType).map(([name, value]) => [value, name]),
);

const V3_EXACT_IN_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "bytes" },
  { type: "bool" },
  { type: "uint256[]" },
] as const;

const V3_EXACT_OUT_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "bytes" },
  { type: "bool" },
  { type: "uint256[]" },
] as const;

const V2_EXACT_IN_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "address[]" },
  { type: "bool" },
  { type: "uint256[]" },
] as const;

const V2_EXACT_OUT_ABI = [
  { type: "address" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "address[]" },
  { type: "bool" },
  { type: "uint256[]" },
] as const;

const THREE_FIELD_ABI = [
  { type: "address" },
  { type: "address" },
  { type: "uint256" },
] as const;

const TWO_FIELD_ABI = [
  { type: "address" },
  { type: "uint256" },
] as const;

function decodePath(path: Hex): readonly { tokenIn: Address; tokenOut: Address; fee: number }[] {
  const body = path.slice(2);
  if (body.length < 40) throw new Error("V3 path is truncated");
  const out: { tokenIn: Address; tokenOut: Address; fee: number }[] = [];
  let tokenIn = `0x${body.slice(0, 40)}` as Address;
  let loc = 40;
  while (loc < body.length) {
    if (body.length - loc < 46) throw new Error("V3 path hop is truncated");
    const fee = Number.parseInt(body.slice(loc, loc + 6), 16);
    const tokenOut = `0x${body.slice(loc + 6, loc + 46)}` as Address;
    out.push({ tokenIn, tokenOut, fee });
    tokenIn = tokenOut;
    loc += 46;
  }
  if (out.length === 0) throw new Error("V3 path has no hops");
  return out;
}

/**
 * The exact-output path is encoded in reverse. Mirrors the canonical SDK
 * `parseV3PathExactOut` so the differential parity test compares the same hop
 * order and fee tiers.
 */
function decodePathExactOut(path: Hex): readonly { tokenIn: Address; tokenOut: Address; fee: number }[] {
  const body = path.slice(2);
  if (body.length < 40) throw new Error("V3 exact-out path is truncated");
  const out: { tokenIn: Address; tokenOut: Address; fee: number }[] = [];
  let tokenIn = `0x${body.slice(body.length - 40)}` as Address;
  let loc = body.length - 86;
  while (loc >= 0) {
    if (loc + 46 > body.length) throw new Error("V3 exact-out path hop is truncated");
    const tokenOut = `0x${body.slice(loc, loc + 40)}` as Address;
    const fee = Number.parseInt(body.slice(loc + 40, loc + 46), 16);
    out.push({ tokenIn, tokenOut, fee });
    tokenIn = tokenOut;
    loc -= 46;
  }
  if (out.length === 0) throw new Error("V3 exact-out path has no hops");
  return out;
}

function commandParams(
  name: string,
  type: number,
  input: Hex,
): Map<string, unknown> {
  const params = new Map<string, unknown>();

  if (type === CommandType.V3_SWAP_EXACT_IN) {
    const [recipient, amountIn, amountOutMin, rawPath, payerIsUser, floors] =
      decodeAbiParameters(V3_EXACT_IN_ABI, input);
    params.set("recipient", recipient);
    params.set("amountIn", amountIn);
    params.set("amountOutMin", amountOutMin);
    params.set("path", decodePath(rawPath));
    params.set("payerIsUser", payerIsUser);
    params.set("minHopPriceX36", floors);
    return params;
  }

  if (type === CommandType.V3_SWAP_EXACT_OUT) {
    const [recipient, amountOut, amountInMax, rawPath, payerIsUser, floors] =
      decodeAbiParameters(V3_EXACT_OUT_ABI, input);
    params.set("recipient", recipient);
    params.set("amountOut", amountOut);
    params.set("amountInMax", amountInMax);
    params.set("path", decodePathExactOut(rawPath));
    params.set("payerIsUser", payerIsUser);
    params.set("minHopPriceX36", floors);
    return params;
  }

  if (type === CommandType.V2_SWAP_EXACT_IN) {
    const [recipient, amountIn, amountOutMin, path, payerIsUser, floors] =
      decodeAbiParameters(V2_EXACT_IN_ABI, input);
    params.set("recipient", recipient);
    params.set("amountIn", amountIn);
    params.set("amountOutMin", amountOutMin);
    params.set("path", path);
    params.set("payerIsUser", payerIsUser);
    params.set("minHopPriceX36", floors);
    return params;
  }

  if (type === CommandType.V2_SWAP_EXACT_OUT) {
    const [recipient, amountOut, amountInMax, path, payerIsUser, floors] =
      decodeAbiParameters(V2_EXACT_OUT_ABI, input);
    params.set("recipient", recipient);
    params.set("amountOut", amountOut);
    params.set("amountInMax", amountInMax);
    params.set("path", path);
    params.set("payerIsUser", payerIsUser);
    params.set("minHopPriceX36", floors);
    return params;
  }

  if (type === CommandType.SWEEP || type === CommandType.TRANSFER) {
    const [token, recipient, amount] = decodeAbiParameters(THREE_FIELD_ABI, input);
    params.set("token", token);
    params.set("recipient", recipient);
    params.set(type === CommandType.TRANSFER ? "value" : "amountMin", amount);
    return params;
  }

  if (type === CommandType.UNWRAP_WETH || type === CommandType.WRAP_ETH) {
    const [recipient, amount] = decodeAbiParameters(TWO_FIELD_ABI, input);
    params.set("recipient", recipient);
    params.set(type === CommandType.UNWRAP_WETH ? "amountMin" : "amount", amount);
    return params;
  }

  // Unknown / non-allowlisted commands only need their name for the verdict;
  // their inputs are not decoded. Callers reject them before field access.
  void name;
  return params;
}

/** R4 allowlist: exact-in V3 plus the settlement commands it may need. */
export const ALLOWED_COMMANDS = [
  "V3_SWAP_EXACT_IN",
  "SWEEP",
  "TRANSFER",
  "UNWRAP_WETH",
] as const;

export type AllowedCommand = (typeof ALLOWED_COMMANDS)[number];

const ALLOWED = new Set<string>(ALLOWED_COMMANDS);
const SETTLEMENT = new Set(["SWEEP", "TRANSFER", "UNWRAP_WETH"]);

export interface ParsedCommand {
  name: string;
  type: number;
  params: Map<string, unknown>;
}

export interface ParsedCall {
  commands: ParsedCommand[];
  deadline: bigint;
  commandTypes: number[];
}

export interface EffectiveRecipient {
  command: string;
  raw: string;
  resolved: Address;
}

export type CommandVerdict =
  | {
      ok: true;
      effectiveFinalRecipient: Address;
      recipients: EffectiveRecipient[];
    }
  | {
      ok: false;
      code: ReasonCode;
      details: string;
      effectiveFinalRecipient?: Address;
      recipients: EffectiveRecipient[];
    };

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  if (isBigNumberLike(value)) return BigInt(String(value));
  throw new Error(`cannot convert ${field} to bigint`);
}

function isBigNumberLike(value: unknown): value is { toString(): string } {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { toString?: unknown }).toString === "function"
  );
}

/**
 * Lenient decode used for diagnostics and tests. Unlike
 * `core.decodeCalldata`, it does not reject an empty `minHopPriceX36` array;
 * the verifier's R3 step does that explicitly.
 *
 * R2: the SDK parser is always called with an explicit V2_1_2 version.
 */
export function parseUniversalRouterCall(calldata: Hex): ParsedCall {
  try {
    const outer = decodeFunctionData({ abi: EXECUTE_ABI, data: calldata });
    const [rawCommands, rawInputs, rawDeadline] = outer.args as unknown as [
      Hex,
      readonly Hex[],
      bigint,
    ];
    const commandTypes = commandTypesOf(rawCommands);
    const commands = commandTypes.map((commandType, index) => {
      const type = commandType & 0x7f;
      const name = COMMAND_NAMES.get(type) ?? `UNKNOWN_${type.toString(16)}`;
      const input = rawInputs[index];
      const values =
        input === undefined ? new Map<string, unknown>() : commandParams(name, type, input);
      return {
        name,
        type,
        params: values as Map<string, unknown>,
      };
    });
    return { deadline: rawDeadline, commands, commandTypes };
  } catch (error) {
    throw new Error(
      `Universal Router 2.1.2 parse failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function commandTypesOf(commands: Hex): number[] {
  const out: number[] = [];
  for (let i = 2; i < commands.length; i += 2) {
    out.push(Number.parseInt(commands.slice(i, i + 2), 16));
  }
  return out;
}

/**
 * R4: allowlist the command stream, reject CONTRACT_BALANCE sentinels, resolve
 * MSG_SENDER/ADDRESS_THIS, and compute the effective final recipient.
 */
export function checkCommands(
  call: ParsedCall,
  mandateRecipient: Address,
  router: Address,
  msgSender: Address,
): CommandVerdict {
  const recipients: EffectiveRecipient[] = [];
  const same = (a: string, b: string): boolean =>
    a.toLowerCase() === b.toLowerCase();

  for (const command of call.commands) {
    if (!ALLOWED.has(command.name)) {
      return {
        ok: false,
        code: "UNALLOWED_COMMAND",
        details: `command ${command.name} (0x${command.type.toString(16)}) is not allowlisted`,
        recipients,
      };
    }

    if (command.name === "V3_SWAP_EXACT_IN") {
      const amountIn = toBigInt(command.params.get("amountIn"), "amountIn");
      const amountOutMin = toBigInt(
        command.params.get("amountOutMin"),
        "amountOutMin",
      );
      if (amountIn === CONTRACT_BALANCE) {
        return {
          ok: false,
          code: "UNALLOWED_COMMAND",
          details: "V3_SWAP_EXACT_IN amountIn uses the CONTRACT_BALANCE sentinel",
          recipients,
        };
      }
      if (amountOutMin === CONTRACT_BALANCE) {
        return {
          ok: false,
          code: "UNALLOWED_COMMAND",
          details:
            "V3_SWAP_EXACT_IN amountOutMin uses the CONTRACT_BALANCE sentinel",
          recipients,
        };
      }
    }

    const rawRecipient = command.params.get("recipient");
    if (typeof rawRecipient !== "string") continue;

    if (SETTLEMENT.has(command.name)) {
      const rawAmount =
        command.name === "TRANSFER"
          ? command.params.get("value")
          : command.params.get("amountMin");
      if (
        rawAmount !== undefined &&
        toBigInt(rawAmount, `${command.name}.amount`) === CONTRACT_BALANCE
      ) {
        return {
          ok: false,
          code: "UNALLOWED_COMMAND",
          details: `${command.name} uses the CONTRACT_BALANCE amount sentinel`,
          recipients,
        };
      }
    }

    const resolved = resolveRecipient(
      rawRecipient as Address,
      router,
      msgSender,
    );
    recipients.push({
      command: command.name,
      raw: rawRecipient,
      resolved,
    });

    if (SETTLEMENT.has(command.name) && !same(resolved, mandateRecipient)) {
      return {
        ok: false,
        code: "UNALLOWED_RECIPIENT",
        details: `${command.name} effective recipient ${resolved} != mandate recipient ${mandateRecipient}`,
        recipients,
      };
    }

    // A V3 swap may pay the mandate recipient directly, or pay the router
    // (ADDRESS_THIS) when a later settlement command forwards the output.
    if (
      command.name === "V3_SWAP_EXACT_IN" &&
      !same(resolved, mandateRecipient) &&
      !same(resolved, router)
    ) {
      return {
        ok: false,
        code: "UNALLOWED_RECIPIENT",
        details: `V3_SWAP_EXACT_IN effective recipient ${resolved} is neither the mandate recipient nor the router`,
        recipients,
      };
    }
  }

  const last = recipients[recipients.length - 1];
  if (last === undefined) {
    return {
      ok: false,
      code: "DECODE_FAILED",
      details: "calldata has no command with a recipient",
      recipients,
    };
  }

  if (!same(last.resolved, mandateRecipient)) {
    // Intermediate V3 hops may pay ADDRESS_THIS only when a later settlement
    // command forwards to the mandate recipient; the last recipient is final.
    return {
      ok: false,
      code: "UNALLOWED_RECIPIENT",
      details: `effective final recipient ${last.resolved} != mandate recipient ${mandateRecipient}`,
      effectiveFinalRecipient: last.resolved,
      recipients,
    };
  }

  return {
    ok: true,
    effectiveFinalRecipient: last.resolved,
    recipients,
  };
}

export { ADDRESS_THIS, CONTRACT_BALANCE, MSG_SENDER };
