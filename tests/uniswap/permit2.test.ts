import { describe, expect, it } from "vitest";
import { decodeFunctionData, type Address } from "viem";
import {
  ERC20_APPROVE_ABI,
  PERMIT2_ABI,
  PERMIT2_MAX_UINT160,
  PERMIT2_MAX_UINT48,
  assertPermit2ApprovalTransaction,
  encodeErc20Approve,
  encodePermit2Approve,
  parsePermitSingle,
} from "../../src/uniswap/permit2.js";
import { PERMIT2, UNIVERSAL_ROUTER_2_1_2, USDC } from "../../src/config.js";

describe("permit2 helpers", () => {
  it("encodes USDC.approve(Permit2, amount)", () => {
    const data = encodeErc20Approve(PERMIT2 as Address, 5_000_000n);
    const decoded = decodeFunctionData({ abi: ERC20_APPROVE_ABI, data });
    expect(decoded.functionName).toBe("approve");
    expect(decoded.args[0].toLowerCase()).toBe(PERMIT2.toLowerCase());
    expect(decoded.args[1]).toBe(5_000_000n);
  });

  it("encodes Permit2.approve(token, spender, amount, expiration)", () => {
    const data = encodePermit2Approve({
      token: USDC as Address,
      spender: UNIVERSAL_ROUTER_2_1_2 as Address,
      amount: PERMIT2_MAX_UINT160,
      expiration: PERMIT2_MAX_UINT48,
    });
    const decoded = decodeFunctionData({ abi: PERMIT2_ABI, data });
    expect(decoded.functionName).toBe("approve");
    expect(decoded.args[0].toLowerCase()).toBe(USDC.toLowerCase());
    expect(decoded.args[1].toLowerCase()).toBe(
      UNIVERSAL_ROUTER_2_1_2.toLowerCase(),
    );
    expect(decoded.args[2]).toBe(PERMIT2_MAX_UINT160);
    expect(BigInt(decoded.args[3] as number)).toBe(PERMIT2_MAX_UINT48);
  });

  it("validates a Permit2 approval transaction", () => {
    const data = encodePermit2Approve({
      token: USDC as Address,
      spender: UNIVERSAL_ROUTER_2_1_2 as Address,
      amount: 1_000_000n,
      expiration: 1_800_000_000n,
    });
    expect(() =>
      assertPermit2ApprovalTransaction({
        to: PERMIT2 as Address,
        data,
        expectedToken: USDC as Address,
        expectedSpender: UNIVERSAL_ROUTER_2_1_2 as Address,
        expectedAmount: 1_000_000n,
        expectedExpiration: 1_800_000_000n,
      }),
    ).not.toThrow();
    expect(() =>
      assertPermit2ApprovalTransaction({
        to: PERMIT2 as Address,
        data,
        expectedToken: USDC as Address,
        expectedSpender: "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E" as Address,
      }),
    ).toThrow(/spender/);
  });

  it("parses the API permitData.values shape", () => {
    const parsed = parsePermitSingle({
      details: {
        token: USDC,
        amount: "1000000",
        expiration: "1798915550",
        nonce: "0",
      },
      spender: UNIVERSAL_ROUTER_2_1_2,
      sigDeadline: "1796325350",
    });
    expect(parsed.details.amount).toBe(1_000_000n);
    expect(parsed.details.expiration).toBe(1_798_915_550n);
    expect(parsed.spender).toBe(UNIVERSAL_ROUTER_2_1_2);
  });
});
