import type { Address, Hex } from "viem";
import {
  DEFAULT_DAILY_CAP,
  DEFAULT_QUOTE_TOLERANCE_BPS,
} from "../config.js";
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
  verifyIdentityGate,
  type IdentityGateInput,
  type IdentityGateResult,
  type IdentityReadProvider,
} from "../ccd/gate.js";
import { decodeCalldata, checkCalldataAgainstMandate, checkSlippageFloors } from "./calldata.js";
import { validateMandate } from "./mandate.js";
import { evaluatePolicy } from "./policy.js";
import { TraceEmitter } from "./trace.js";

export interface VerifyRequest {
  intent: SwapIntent;
  mandate: Mandate;
  signature: Hex;
  /** Address of the agent attempting to act. */
  agent: Address;
  apiQuote: Quote;
  onchainQuote: Quote;
  calldata: Hex;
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

export interface VerifyOptions {
  ledger?: LedgerReader;
  dailyCap?: bigint;
  quoteToleranceBps?: number | bigint;
  /** Opt-in Concordium identity gate. Off when omitted. */
  identityGate?: IdentityGateOption;
  /** Called only after every check passes (R5). */
  signTransaction?: (intent: SwapIntent, mandate: Mandate) => Promise<Hex>;
  /** Clock for TraceEvent timestamps only. */
  clock?: () => number;
}

export type VerifyResult =
  | { ok: true; trace: TraceEvent[]; signature?: Hex; identity?: IdentityGateResult }
  | {
      ok: false;
      code: ReasonCode;
      details: string;
      trace: TraceEvent[];
      identity?: IdentityGateResult;
    };

export type QuoteCheck =
  | { ok: true; divergenceBps: bigint }
  | { ok: false; code: ReasonCode; details: string };

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * R6: cross-check two independent quotes. Divergence is measured on amountOut
 * in integer basis points against the larger quote.
 */
export function checkQuoteDivergence(
  apiQuote: Quote,
  onchainQuote: Quote,
  toleranceBps: number | bigint = DEFAULT_QUOTE_TOLERANCE_BPS,
): QuoteCheck {
  const api = QuoteSchema.parse(apiQuote);
  const onchain = QuoteSchema.parse(onchainQuote);
  const tolerance = BigInt(toleranceBps);

  if (
    !sameAddress(api.tokenIn, onchain.tokenIn) ||
    !sameAddress(api.tokenOut, onchain.tokenOut)
  ) {
    return {
      ok: false,
      code: "QUOTE_DIVERGENCE",
      details: "quote token pairs differ",
    };
  }

  if (api.amountIn !== onchain.amountIn) {
    return {
      ok: false,
      code: "QUOTE_DIVERGENCE",
      details: `quote amountIn differs: ${api.amountIn} vs ${onchain.amountIn}`,
    };
  }

  const diff =
    api.amountOut >= onchain.amountOut
      ? api.amountOut - onchain.amountOut
      : onchain.amountOut - api.amountOut;
  const denominator =
    api.amountOut >= onchain.amountOut ? api.amountOut : onchain.amountOut;

  if (denominator === 0n) {
    return diff === 0n
      ? { ok: true, divergenceBps: 0n }
      : {
          ok: false,
          code: "QUOTE_DIVERGENCE",
          details: "one quote is zero and the other is non-zero",
        };
  }

  const divergenceBps = (diff * 10_000n) / denominator;
  if (divergenceBps > tolerance) {
    return {
      ok: false,
      code: "QUOTE_DIVERGENCE",
      details: `quote divergence ${divergenceBps} bps > tolerance ${tolerance} bps`,
    };
  }

  return { ok: true, divergenceBps };
}

const STEPS = [
  "identity",
  "mandate",
  "policy",
  "quote",
  "decode",
  "calldata",
  "slippage",
  "sign",
] as const;

/**
 * Orchestrates intent -> mandate -> policy -> quote -> calldata -> slippage.
 * Fails closed: the first failure wins and the signing callback is never
 * invoked on failure. The ledger is read, never written here; callers call
 * `addSpend` only after a successful execution (R7).
 */
export async function verifySwap(
  request: VerifyRequest,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  const intent = SwapIntentSchema.parse(request.intent);
  const mandate = MandateSchema.parse(request.mandate);
  const trace = new TraceEmitter(options.clock);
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
        identity,
      };
    }
    trace.emit("identity", "pass", undefined, {
      code: identity.code,
      checks: identity.snapshot.checks,
    });
  }

  const fail = (
    step: string,
    code: ReasonCode,
    details: string,
  ): VerifyResult => {
    trace.emit(step, "fail", code, { details });
    const stepIndex = STEPS.indexOf(step as (typeof STEPS)[number]);
    for (let i = stepIndex + 1; i < STEPS.length; i += 1) {
      trace.emit(STEPS[i]!, "skip");
    }
    return {
      ok: false,
      code,
      details,
      trace: trace.list(),
      ...(identity !== undefined ? { identity } : {}),
    };
  };

  // --- 1. Mandate: signature, expiry, agent binding -----------------------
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

  // --- 2. Policy: intent vs mandate + daily cap ---------------------------
  const spentToday = options.ledger ? options.ledger.getSpentToday() : 0n;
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
    spentToday: spentToday.toString(),
    dailyCap: dailyCap.toString(),
    amountIn: intent.amountIn.toString(),
  });

  // --- 3. Quote cross-check ------------------------------------------------
  const quoteCheck = checkQuoteDivergence(
    request.apiQuote,
    request.onchainQuote,
    tolerance,
  );
  if (!quoteCheck.ok) {
    return fail("quote", quoteCheck.code, quoteCheck.details);
  }
  trace.emit("quote", "pass", undefined, {
    divergenceBps: quoteCheck.divergenceBps.toString(),
    toleranceBps: BigInt(tolerance).toString(),
  });

  // --- 4. Decode the executable payload -----------------------------------
  const decoded = decodeCalldata(request.calldata);
  if (!decoded.ok) {
    return fail("decode", decoded.code, decoded.details);
  }
  trace.emit("decode", "pass", undefined, {
    swapCount: decoded.data.swaps.length,
    deadline: decoded.data.deadline.toString(),
    commandTypes: decoded.data.commandTypes,
  });

  // --- 5. Calldata semantics vs mandate (R4) ------------------------------
  const calldataCheck = checkCalldataAgainstMandate(
    decoded.data,
    mandate,
    intent,
    request.now,
  );
  if (!calldataCheck.ok) {
    return fail("calldata", calldataCheck.code, calldataCheck.details);
  }
  trace.emit("calldata", "pass", undefined, {
    swaps: decoded.data.swaps.length,
    router: intent.router,
    recipient: mandate.recipient,
  });

  // --- 6. Slippage floors (R3) --------------------------------------------
  for (const [index, swap] of decoded.data.swaps.entries()) {
    const slippageCheck = checkSlippageFloors(swap, mandate.minAmountOut);
    if (!slippageCheck.ok) {
      return fail(
        "slippage",
        slippageCheck.code,
        `swap[${index}] ${slippageCheck.details}`,
      );
    }
  }
  trace.emit("slippage", "pass", undefined, {
    hops: decoded.data.swaps.map((swap) => swap.path.length),
  });

  // --- 7. Sign (only reached when every check passed) ---------------------
  let signature: Hex | undefined;
  if (options.signTransaction) {
    signature = await options.signTransaction(intent, mandate);
  }
  trace.emit("sign", "pass", undefined, {
    signed: signature !== undefined,
  });

  return {
    ok: true,
    trace: trace.list(),
    ...(signature !== undefined ? { signature } : {}),
    ...(identity !== undefined ? { identity } : {}),
  };
}
