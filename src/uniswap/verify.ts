import type { Address, Hex } from "viem";
import {
  CHAIN_ID,
  DEFAULT_DAILY_CAP,
  DEFAULT_QUOTE_TOLERANCE_BPS,
  UNIVERSAL_ROUTER_2_1_2,
  V3_FEE_TIERS,
} from "../config.js";
import {
  verifyIdentityGate,
  type IdentityGateInput,
  type IdentityGateResult,
  type IdentityReadProvider,
} from "../ccd/gate.js";
import {
  MandateSchema,
  QuoteSchema,
  SwapIntentSchema,
  type Mandate,
  type Quote,
  type ReasonCode,
  type SwapIntent,
  type TraceEvent,
} from "../types.js";
import {
  checkCalldataAgainstMandate,
  checkSlippageFloors,
  decodeCalldata,
} from "../core/calldata.js";
import { validateMandate } from "../core/mandate.js";
import { evaluatePolicy } from "../core/policy.js";
import { TraceEmitter } from "../core/trace.js";
import { checkQuoteDivergence } from "../core/verifier.js";
import {
  checkCommands,
  parseUniversalRouterCall,
  type ParsedCall,
} from "./commands.js";

/**
 * Header-compatible swap transaction returned by `/v1/swap` (or the quote's
 * `swapTransaction`). `value` is normalized to bigint before verification.
 */
export interface UniswapSwapTransaction {
  to: Address;
  from?: Address;
  data: Hex;
  value: bigint;
  chainId: number;
}

export interface VerifyUniswapRequest {
  intent: SwapIntent;
  mandate: Mandate;
  signature: Hex;
  /** Address of the agent attempting to act (AGENT_A). */
  agent: Address;
  apiQuote: Quote;
  onchainQuote: Quote;
  swap: UniswapSwapTransaction;
  /** UNIX seconds; injected for deterministic tests. */
  now: bigint;
}

export interface LedgerReader {
  getSpentToday(): bigint;
}

export interface IdentityGateOption {
  input: IdentityGateInput;
  provider: IdentityReadProvider;
  /** Legacy callers default to off; the VeriGate pipeline always enforces it. */
  enabled?: boolean;
}

export interface VerifyUniswapOptions {
  ledger?: LedgerReader;
  dailyCap?: bigint;
  quoteToleranceBps?: number | bigint;
  allowedFeeTiers?: readonly number[];
  /** Opt-in Concordium identity gate. Off when omitted. */
  identityGate?: IdentityGateOption;
  clock?: () => number;
}

export interface Diagnostic {
  code: ReasonCode;
  details: string;
}

export interface DecodedCommandSummary {
  name: string;
  type: number;
  recipient?: string;
  amountIn?: string;
  amountOutMin?: string;
  path?: { tokenIn: string; tokenOut: string; fee: number }[];
  minHopPriceX36?: string[];
}

export interface DecodedSwapSummary {
  deadline: string;
  commandTypes: number[];
  commands: DecodedCommandSummary[];
  effectiveFinalRecipient?: string;
  swaps: {
    recipient: string;
    effectiveRecipient?: string;
    amountIn: string;
    amountOutMin: string;
    tokenIn: string;
    tokenOut: string;
    path: { tokenIn: string; tokenOut: string; fee: number }[];
    minHopPriceX36?: string[];
  }[];
}

export type UniswapVerifyResult =
  | {
      ok: true;
      trace: TraceEvent[];
      diagnostics: Diagnostic[];
      decoded: DecodedSwapSummary;
      identity?: IdentityGateResult;
    }
  | {
      ok: false;
      code: ReasonCode;
      details: string;
      trace: TraceEvent[];
      diagnostics: Diagnostic[];
      decoded?: DecodedSwapSummary;
      identity?: IdentityGateResult;
    };

const STEPS = [
  "identity",
  "mandate",
  "policy",
  "quote",
  "envelope",
  "decode",
  "commands",
  "calldata",
  "slippage",
] as const;

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function asBigInt(value: unknown, field: string): bigint {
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

function pathOf(command: { params: Map<string, unknown> }): {
  tokenIn: string;
  tokenOut: string;
  fee: number;
}[] {
  const raw = command.params.get("path");
  if (!Array.isArray(raw)) return [];
  return raw.map((hop, index) => {
    const candidate = hop as {
      tokenIn?: unknown;
      tokenOut?: unknown;
      fee?: unknown;
    };
    if (
      typeof candidate.tokenIn !== "string" ||
      typeof candidate.tokenOut !== "string" ||
      typeof candidate.fee !== "number"
    ) {
      throw new Error(`path hop ${index} is malformed`);
    }
    return {
      tokenIn: candidate.tokenIn,
      tokenOut: candidate.tokenOut,
      fee: candidate.fee,
    };
  });
}

/**
 * Build a serializable summary from the lenient parse. This is what gets saved
 * to `data/uniswap-evidence.json` and printed in the Stage A report.
 */
export function summarizeParsedCall(
  call: ParsedCall,
  commandRecipients?: { command: string; resolved: Address }[],
): DecodedSwapSummary {
  const effectiveFinalRecipient =
    commandRecipients !== undefined && commandRecipients.length > 0
      ? commandRecipients[commandRecipients.length - 1]!.resolved
      : undefined;

  return {
    deadline: call.deadline.toString(),
    commandTypes: call.commandTypes,
    commands: call.commands.map((command) => {
      const recipient = command.params.get("recipient");
      const amountIn = command.params.get("amountIn");
      const amountOutMin = command.params.get("amountOutMin");
      const floors = command.params.get("minHopPriceX36");
      return {
        name: command.name,
        type: command.type,
        ...(typeof recipient === "string" ? { recipient } : {}),
        ...(amountIn !== undefined
          ? { amountIn: asBigInt(amountIn, "amountIn").toString() }
          : {}),
        ...(amountOutMin !== undefined
          ? { amountOutMin: asBigInt(amountOutMin, "amountOutMin").toString() }
          : {}),
        ...(command.name === "V3_SWAP_EXACT_IN" ? { path: pathOf(command) } : {}),
        ...(Array.isArray(floors)
          ? {
              minHopPriceX36: floors.map((floor, index) =>
                asBigInt(floor, `minHopPriceX36[${index}]`).toString(),
              ),
            }
          : {}),
      };
    }),
    ...(effectiveFinalRecipient !== undefined
      ? { effectiveFinalRecipient }
      : {}),
    swaps: call.commands
      .filter((command) => command.name === "V3_SWAP_EXACT_IN")
      .map((command) => {
        const path = pathOf(command);
        const floors = command.params.get("minHopPriceX36");
        return {
          recipient: String(command.params.get("recipient")) as Address,
          ...(commandRecipients !== undefined
            ? (() => {
                const match = commandRecipients.find(
                  (item) => item.command === "V3_SWAP_EXACT_IN",
                );
                return match !== undefined
                  ? { effectiveRecipient: match.resolved }
                  : {};
              })()
            : {}),
          amountIn: asBigInt(command.params.get("amountIn"), "amountIn").toString(),
          amountOutMin: asBigInt(
            command.params.get("amountOutMin"),
            "amountOutMin",
          ).toString(),
          tokenIn: path[0]?.tokenIn ?? "",
          tokenOut: path[path.length - 1]?.tokenOut ?? "",
          path,
          ...(Array.isArray(floors)
            ? {
                minHopPriceX36: floors.map((floor, index) =>
                  asBigInt(floor, `minHopPriceX36[${index}]`).toString(),
                ),
              }
            : {}),
        };
      }),
  };
}

/**
 * Collect every independent violation for review. The canonical verdict still
 * fails on the first step in `STEPS`; diagnostics are deliberately exhaustive.
 */
function collectDiagnostics(input: {
  request: VerifyUniswapRequest;
  parsed?: ParsedCall;
  parsedError?: string;
  commandVerdict?: ReturnType<typeof checkCommands>;
  strictDecode?: ReturnType<typeof decodeCalldata>;
  calldataCheck?: ReturnType<typeof checkCalldataAgainstMandate>;
  slippageChecks?: ReturnType<typeof checkSlippageFloors>[];
  allowedFeeTiers: readonly number[];
}): Diagnostic[] {
  const out: Diagnostic[] = [];
  const { request } = input;

  // R5 envelope.
  if (!sameAddress(request.swap.to, UNIVERSAL_ROUTER_2_1_2)) {
    out.push({
      code: "UNALLOWED_ROUTER",
      details: `swap.to ${request.swap.to} != UR 2.1.2 ${UNIVERSAL_ROUTER_2_1_2}`,
    });
  }
  if (request.swap.value !== 0n) {
    out.push({
      code: "UNALLOWED_VALUE",
      details: `swap.value ${request.swap.value} != 0 for an ERC-20 input`,
    });
  }
  if (request.swap.chainId !== CHAIN_ID) {
    out.push({
      code: "UNALLOWED_CHAIN",
      details: `swap.chainId ${request.swap.chainId} != ${CHAIN_ID}`,
    });
  }

  if (input.parsedError !== undefined) {
    out.push({ code: "DECODE_FAILED", details: input.parsedError });
    return out;
  }

  if (input.commandVerdict !== undefined && !input.commandVerdict.ok) {
    out.push({
      code: input.commandVerdict.code,
      details: input.commandVerdict.details,
    });
  }

  if (input.parsed !== undefined) {
    for (const command of input.parsed.commands) {
      if (command.name !== "V3_SWAP_EXACT_IN") continue;
      const path = pathOf(command);
      const amountIn = asBigInt(command.params.get("amountIn"), "amountIn");
      const amountOutMin = asBigInt(
        command.params.get("amountOutMin"),
        "amountOutMin",
      );
      if (amountIn > request.mandate.maxAmountIn) {
        out.push({
          code: "EXCEEDS_MAX_IN",
          details: `amountIn ${amountIn} > mandate maxAmountIn ${request.mandate.maxAmountIn}`,
        });
      }
      if (amountOutMin < request.mandate.minAmountOut) {
        out.push({
          code: "BELOW_MIN_OUT",
          details: `amountOutMin ${amountOutMin} < mandate minAmountOut ${request.mandate.minAmountOut}`,
        });
      }
      if (
        !sameAddress(path[0]?.tokenIn ?? "", request.mandate.tokenIn) ||
        !sameAddress(
          path[path.length - 1]?.tokenOut ?? "",
          request.mandate.tokenOut,
        )
      ) {
        out.push({
          code: "UNALLOWED_TOKEN",
          details: `path ${path[0]?.tokenIn ?? "?"}->${path[path.length - 1]?.tokenOut ?? "?"} != mandate ${request.mandate.tokenIn}->${request.mandate.tokenOut}`,
        });
      }
      for (const hop of path) {
        if (!input.allowedFeeTiers.includes(hop.fee)) {
          out.push({
            code: "UNALLOWED_FEE_TIER",
            details: `V3 hop fee ${hop.fee} not in allowlist [${input.allowedFeeTiers.join(", ")}]`,
          });
        }
      }
      const floors = command.params.get("minHopPriceX36");
      if (!Array.isArray(floors) || floors.length === 0) {
        out.push({
          code: "SLIPPAGE_FIELD_MISSING",
          details: "V3_SWAP_EXACT_IN has no minHopPriceX36 per-hop floors",
        });
      } else if (floors.length !== path.length) {
        out.push({
          code: "SLIPPAGE_FLOOR_TAMPERED",
          details: `minHopPriceX36 has ${floors.length} floors for ${path.length} hops`,
        });
      }
    }

    if (input.parsed.deadline > request.mandate.deadline) {
      out.push({
        code: "DEADLINE_PASSED",
        details: `execute deadline ${input.parsed.deadline} > mandate deadline ${request.mandate.deadline}`,
      });
    }
    if (input.parsed.deadline <= request.now) {
      out.push({
        code: "DEADLINE_PASSED",
        details: `execute deadline ${input.parsed.deadline} <= now ${request.now}`,
      });
    }
  }

  if (input.strictDecode !== undefined && !input.strictDecode.ok) {
    out.push({
      code: input.strictDecode.code,
      details: input.strictDecode.details,
    });
  }
  if (input.calldataCheck !== undefined && !input.calldataCheck.ok) {
    out.push({
      code: input.calldataCheck.code,
      details: input.calldataCheck.details,
    });
  }
  for (const check of input.slippageChecks ?? []) {
    if (!check.ok) out.push({ code: check.code, details: check.details });
  }

  // De-duplicate by code+details while preserving order.
  const seen = new Set<string>();
  return out.filter((item) => {
    const key = `${item.code}\u0000${item.details}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Full pre-sign verification for a Uniswap Trading API swap.
 *
 * Fails closed: the first failing step in `STEPS` determines `code`, no signing
 * callback exists here, and nothing is broadcast. `diagnostics` records every
 * independent violation for review.
 */
export async function verifyUniswapSwap(
  request: VerifyUniswapRequest,
  options: VerifyUniswapOptions = {},
): Promise<UniswapVerifyResult> {
  const intent = SwapIntentSchema.parse(request.intent);
  const mandate = MandateSchema.parse(request.mandate);
  const apiQuote = QuoteSchema.parse(request.apiQuote);
  const onchainQuote = QuoteSchema.parse(request.onchainQuote);
  const trace = new TraceEmitter(options.clock);
  const allowedFeeTiers = options.allowedFeeTiers ?? V3_FEE_TIERS;
  const tolerance = options.quoteToleranceBps ?? DEFAULT_QUOTE_TOLERANCE_BPS;

  let identity: IdentityGateResult | undefined;
  if (options.identityGate && options.identityGate.enabled !== false) {
    identity = await verifyIdentityGate(
      options.identityGate.input,
      options.identityGate.provider,
    );
    if (!identity.allowed) {
      trace.emit("identity", "fail", identity.code, {
        reasons: identity.reasons,
        snapshot: identity.snapshot,
      });
      for (let i = 1; i < STEPS.length; i += 1) {
        trace.emit(STEPS[i]!, "skip");
      }
      return {
        ok: false,
        code: identity.code,
        details: identity.reasons.join("; "),
        trace: trace.list(),
        diagnostics: [],
        identity,
      };
    }
    trace.emit("identity", "pass", undefined, {
      code: identity.code,
      checks: identity.snapshot.checks,
    });
  }

  let parsed: ParsedCall | undefined;
  let parsedError: string | undefined;
  let commandVerdict: ReturnType<typeof checkCommands> | undefined;
  let strictDecode: ReturnType<typeof decodeCalldata> | undefined;
  let calldataCheck: ReturnType<typeof checkCalldataAgainstMandate> | undefined;
  let slippageChecks: ReturnType<typeof checkSlippageFloors>[] | undefined;

  const finish = (
    ok: boolean,
    code: ReasonCode | undefined,
    details: string,
    failedStep?: string,
  ): UniswapVerifyResult => {
    let diagnostics: Diagnostic[];
    try {
      diagnostics = collectDiagnostics({
        request,
        ...(parsed !== undefined ? { parsed } : {}),
        ...(parsedError !== undefined ? { parsedError } : {}),
        ...(commandVerdict !== undefined ? { commandVerdict } : {}),
        ...(strictDecode !== undefined ? { strictDecode } : {}),
        ...(calldataCheck !== undefined ? { calldataCheck } : {}),
        ...(slippageChecks !== undefined ? { slippageChecks } : {}),
        allowedFeeTiers,
      });
    } catch (error) {
      diagnostics = [
        {
          code: "DECODE_FAILED",
          details: `diagnostic collection failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
      ];
    }

    let decoded: DecodedSwapSummary | undefined;
    try {
      decoded =
        parsed !== undefined
          ? summarizeParsedCall(
              parsed,
              commandVerdict?.recipients.map((item) => ({
                command: item.command,
                resolved: item.resolved,
              })),
            )
          : undefined;
    } catch {
      decoded = undefined;
    }

    if (ok) {
      return {
        ok: true,
        trace: trace.list(),
        diagnostics,
        decoded: decoded!,
        ...(identity !== undefined ? { identity } : {}),
      };
    }

    const stepIndex = failedStep
      ? STEPS.indexOf(failedStep as (typeof STEPS)[number])
      : -1;
    for (let i = stepIndex + 1; i < STEPS.length; i += 1) {
      trace.emit(STEPS[i]!, "skip");
    }
    return {
      ok: false,
      code: code!,
      details,
      trace: trace.list(),
      diagnostics,
      ...(decoded !== undefined ? { decoded } : {}),
      ...(identity !== undefined ? { identity } : {}),
    };
  };

  const fail = (
    step: string,
    code: ReasonCode,
    details: string,
  ): UniswapVerifyResult => {
    trace.emit(step, "fail", code, { details });
    return finish(false, code, details, step);
  };

  // --- 1. Mandate ---------------------------------------------------------
  const mandateCheck = await validateMandate(
    mandate,
    request.signature,
    request.now,
    request.agent,
  );
  if (!mandateCheck.ok) {
    return fail("mandate", mandateCheck.code, mandateCheck.details);
  }
  trace.emit("mandate", "pass", undefined, {
    owner: mandateCheck.owner,
    agent: mandate.agent,
    deadline: mandate.deadline.toString(),
  });

  // --- 2. Policy ----------------------------------------------------------
  const spentToday = options.ledger?.getSpentToday() ?? 0n;
  const dailyCap = options.dailyCap ?? DEFAULT_DAILY_CAP;
  const policyCheck = evaluatePolicy(intent, mandate, {
    spentToday,
    dailyCap,
    now: request.now,
  });
  if (!policyCheck.ok) {
    return fail("policy", policyCheck.code, policyCheck.details);
  }
  trace.emit("policy", "pass", undefined, {
    amountIn: intent.amountIn.toString(),
    spentToday: spentToday.toString(),
    dailyCap: dailyCap.toString(),
  });

  // --- 3. Quote divergence (R9) ------------------------------------------
  const quoteCheck = checkQuoteDivergence(apiQuote, onchainQuote, tolerance);
  if (!quoteCheck.ok) {
    return fail("quote", quoteCheck.code, quoteCheck.details);
  }
  trace.emit("quote", "pass", undefined, {
    divergenceBps: quoteCheck.divergenceBps.toString(),
    toleranceBps: BigInt(tolerance).toString(),
  });

  // --- 4. Envelope (R5) ---------------------------------------------------
  if (!sameAddress(request.swap.to, UNIVERSAL_ROUTER_2_1_2)) {
    return fail(
      "envelope",
      "UNALLOWED_ROUTER",
      `swap.to ${request.swap.to} != UR 2.1.2 ${UNIVERSAL_ROUTER_2_1_2}`,
    );
  }
  if (request.swap.value !== 0n) {
    return fail(
      "envelope",
      "UNALLOWED_VALUE",
      `swap.value ${request.swap.value} != 0 for an ERC-20 input`,
    );
  }
  if (request.swap.chainId !== CHAIN_ID) {
    return fail(
      "envelope",
      "UNALLOWED_CHAIN",
      `swap.chainId ${request.swap.chainId} != ${CHAIN_ID}`,
    );
  }
  trace.emit("envelope", "pass", undefined, {
    to: request.swap.to,
    value: request.swap.value.toString(),
    chainId: request.swap.chainId,
  });

  // --- 5. Decode (R2) ------------------------------------------------------
  try {
    parsed = parseUniversalRouterCall(request.swap.data);
  } catch (error) {
    parsedError = error instanceof Error ? error.message : String(error);
    return fail("decode", "DECODE_FAILED", parsedError);
  }
  strictDecode = decodeCalldata(request.swap.data);
  trace.emit("decode", "pass", undefined, {
    commandTypes: parsed.commandTypes,
    deadline: parsed.deadline.toString(),
  });

  // --- 6. Command allowlist + effective recipient (R4) --------------------
  commandVerdict = checkCommands(
    parsed,
    mandate.recipient,
    intent.router,
    request.agent,
  );
  if (!commandVerdict.ok) {
    return fail("commands", commandVerdict.code, commandVerdict.details);
  }
  trace.emit("commands", "pass", undefined, {
    commands: parsed.commands.map((command) => command.name),
    effectiveFinalRecipient: commandVerdict.effectiveFinalRecipient,
  });

  // --- 7. Calldata semantics (R6/R7/R8) -----------------------------------
  if (!strictDecode.ok) {
    return fail("calldata", strictDecode.code, strictDecode.details);
  }
  calldataCheck = checkCalldataAgainstMandate(
    strictDecode.data,
    mandate,
    intent,
    request.now,
    request.agent,
    allowedFeeTiers,
  );
  if (!calldataCheck.ok) {
    return fail("calldata", calldataCheck.code, calldataCheck.details);
  }
  trace.emit("calldata", "pass", undefined, {
    swaps: strictDecode.data.swaps.length,
    feeTiers: strictDecode.data.feeTiers,
    recipient: mandate.recipient,
  });

  // --- 8. Per-hop slippage floors (R3) ------------------------------------
  slippageChecks = [];
  for (const [index, swap] of strictDecode.data.swaps.entries()) {
    const check = checkSlippageFloors(swap, mandate.minAmountOut);
    slippageChecks.push(check);
    if (!check.ok) {
      return fail(
        "slippage",
        check.code,
        `swap[${index}] ${check.details}`,
      );
    }
  }
  trace.emit("slippage", "pass", undefined, {
    hops: strictDecode.data.swaps.map((swap) => swap.path.length),
  });

  return finish(true, undefined, "");
}
