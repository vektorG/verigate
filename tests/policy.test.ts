import { describe, expect, it } from "vitest";
import { evaluatePolicy, type PolicyContext } from "../src/core/policy.js";
import { SWAP_ROUTER02, USDC, WETH } from "../src/config.js";
import type { Address } from "viem";
import {
  MAX_AMOUNT_IN,
  NOW,
  buildTestIntent,
  buildTestMandate,
} from "./helpers/fixtures.js";

function context(overrides: Partial<PolicyContext> = {}): PolicyContext {
  return {
    spentToday: 0n,
    dailyCap: 10n * MAX_AMOUNT_IN,
    now: NOW,
    ...overrides,
  };
}

describe("policy", () => {
  it("passes a fully compliant intent", () => {
    const result = evaluatePolicy(buildTestIntent(), buildTestMandate(), context());
    expect(result).toEqual({ ok: true });
  });

  it("rejects amountIn above maxAmountIn", () => {
    const result = evaluatePolicy(
      buildTestIntent({ amountIn: MAX_AMOUNT_IN + 1n }),
      buildTestMandate(),
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("EXCEEDS_MAX_IN");
  });

  it("rejects when the daily cap would be exceeded", () => {
    const result = evaluatePolicy(
      buildTestIntent(),
      buildTestMandate(),
      context({ spentToday: 9n * MAX_AMOUNT_IN + 1n, dailyCap: 10n * MAX_AMOUNT_IN }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("DAILY_CAP");
  });

  it("rejects an unallowed token pair", () => {
    const result = evaluatePolicy(
      buildTestIntent({ tokenOut: USDC as Address, tokenIn: USDC as Address }),
      buildTestMandate(),
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_TOKEN");
  });

  it("rejects an unallowed router", () => {
    const result = evaluatePolicy(
      buildTestIntent({ router: SWAP_ROUTER02 as Address }),
      buildTestMandate(),
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_ROUTER");
  });

  it("rejects an unallowed recipient", () => {
    const result = evaluatePolicy(
      buildTestIntent({ recipient: WETH as Address }),
      buildTestMandate(),
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_RECIPIENT");
  });

  it("rejects minAmountOut below the mandate floor", () => {
    const mandate = buildTestMandate();
    const result = evaluatePolicy(
      buildTestIntent({ minAmountOut: mandate.minAmountOut - 1n }),
      mandate,
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("BELOW_MIN_OUT");
  });

  it("rejects a past execution deadline", () => {
    const result = evaluatePolicy(
      buildTestIntent({ deadline: NOW }),
      buildTestMandate({ deadline: NOW + 100n }),
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("DEADLINE_PASSED");
  });

  it("is deterministic for identical inputs", () => {
    const intent = buildTestIntent();
    const mandate = buildTestMandate();
    expect(evaluatePolicy(intent, mandate, context())).toEqual(
      evaluatePolicy(intent, mandate, context()),
    );
  });
});
