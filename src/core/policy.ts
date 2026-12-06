import type { Mandate, ReasonCode, SwapIntent } from "../types.js";

export interface PolicyContext {
  /** Base units already spent today (UTC) for this mandate token. */
  spentToday: bigint;
  /** Daily ceiling in base units of tokenIn. */
  dailyCap: bigint;
  /** Current UNIX time in seconds. */
  now: bigint;
}

export type PolicyResult =
  | { ok: true }
  | { ok: false; code: ReasonCode; details: string };

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Pure, deterministic policy engine. No I/O, no clocks, no network: callers
 * inject `now`, `spentToday`, and `dailyCap`. Fails closed on the first breach.
 */
export function evaluatePolicy(
  intent: SwapIntent,
  mandate: Mandate,
  context: PolicyContext,
): PolicyResult {
  if (
    !sameAddress(intent.tokenIn, mandate.tokenIn) ||
    !sameAddress(intent.tokenOut, mandate.tokenOut)
  ) {
    return {
      ok: false,
      code: "UNALLOWED_TOKEN",
      details: `intent tokens ${intent.tokenIn}->${intent.tokenOut} do not match mandate ${mandate.tokenIn}->${mandate.tokenOut}`,
    };
  }

  if (!sameAddress(intent.router, mandate.allowedRouter)) {
    return {
      ok: false,
      code: "UNALLOWED_ROUTER",
      details: `intent router ${intent.router} != allowed router ${mandate.allowedRouter}`,
    };
  }

  if (!sameAddress(intent.recipient, mandate.recipient)) {
    return {
      ok: false,
      code: "UNALLOWED_RECIPIENT",
      details: `intent recipient ${intent.recipient} != allowed recipient ${mandate.recipient}`,
    };
  }

  if (intent.amountIn > mandate.maxAmountIn) {
    return {
      ok: false,
      code: "EXCEEDS_MAX_IN",
      details: `amountIn ${intent.amountIn} > maxAmountIn ${mandate.maxAmountIn}`,
    };
  }

  if (intent.minAmountOut < mandate.minAmountOut) {
    return {
      ok: false,
      code: "BELOW_MIN_OUT",
      details: `minAmountOut ${intent.minAmountOut} < mandate minAmountOut ${mandate.minAmountOut}`,
    };
  }

  if (intent.deadline > mandate.deadline) {
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      details: `intent deadline ${intent.deadline} > mandate deadline ${mandate.deadline}`,
    };
  }

  if (intent.deadline <= context.now) {
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      details: `intent deadline ${intent.deadline} <= now ${context.now}`,
    };
  }

  if (context.spentToday + intent.amountIn > context.dailyCap) {
    return {
      ok: false,
      code: "DAILY_CAP",
      details: `spentToday ${context.spentToday} + amountIn ${intent.amountIn} > dailyCap ${context.dailyCap}`,
    };
  }

  return { ok: true };
}
