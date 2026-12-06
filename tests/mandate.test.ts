import { describe, expect, it } from "vitest";
import {
  buildMandate,
  recoverMandateOwner,
  signMandate,
  validateMandate,
} from "../src/core/mandate.js";
import {
  NOW,
  agentAccount,
  buildTestMandate,
  ownerAccount,
} from "./helpers/fixtures.js";

describe("mandate", () => {
  it("sign -> recover returns the owner", async () => {
    const mandate = buildTestMandate();
    const signature = await signMandate(ownerAccount, mandate);
    const recovered = await recoverMandateOwner(mandate, signature);
    expect(recovered.toLowerCase()).toBe(mandate.owner.toLowerCase());
  });

  it("validates a correctly signed, unexpired mandate for the right agent", async () => {
    const mandate = buildTestMandate();
    const signature = await signMandate(ownerAccount, mandate);
    const result = await validateMandate(
      mandate,
      signature,
      NOW,
      agentAccount.address,
    );
    expect(result.ok).toBe(true);
  });

  it("rejects a tampered field with MANDATE_BAD_SIGNATURE", async () => {
    const mandate = buildTestMandate();
    const signature = await signMandate(ownerAccount, mandate);
    const tampered = { ...mandate, maxAmountIn: mandate.maxAmountIn + 1n };
    const result = await validateMandate(
      tampered,
      signature,
      NOW,
      agentAccount.address,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("MANDATE_BAD_SIGNATURE");
  });

  it("rejects an expired mandate with MANDATE_EXPIRED", async () => {
    const mandate = buildTestMandate({ deadline: NOW });
    const signature = await signMandate(ownerAccount, mandate);
    const result = await validateMandate(
      mandate,
      signature,
      NOW,
      agentAccount.address,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("MANDATE_EXPIRED");
  });

  it("rejects a mandate bound to a different agent", async () => {
    const mandate = buildTestMandate();
    const signature = await signMandate(ownerAccount, mandate);
    const result = await validateMandate(
      mandate,
      signature,
      NOW,
      ownerAccount.address,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("MANDATE_AGENT_MISMATCH");
  });

  it("builds a parsed mandate with bigint amounts", () => {
    const mandate = buildMandate(buildTestMandate());
    expect(typeof mandate.maxAmountIn).toBe("bigint");
    expect(typeof mandate.minAmountOut).toBe("bigint");
    expect(typeof mandate.deadline).toBe("bigint");
  });
});
