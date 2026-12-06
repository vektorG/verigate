import { describe, expect, it } from "vitest";
import { signMandate } from "../src/core/mandate.js";
import { TraceEmitter } from "../src/core/trace.js";
import { verifySwap } from "../src/core/verifier.js";
import {
  NOW,
  agentAccount,
  buildTestIntent,
  buildTestMandate,
  buildTestQuote,
  buildV3SwapCalldata,
  ownerAccount,
} from "./helpers/fixtures.js";

const EXPECTED_STEPS = [
  "mandate",
  "policy",
  "quote",
  "decode",
  "calldata",
  "slippage",
  "sign",
];

describe("trace", () => {
  it("emits a fully-formed event", () => {
    const emitter = new TraceEmitter(() => 1234);
    const event = emitter.emit("policy", "fail", "DAILY_CAP", {
      spent: "10",
    });
    expect(event).toEqual({
      ts: 1234,
      step: "policy",
      verdict: "fail",
      code: "DAILY_CAP",
      details: { spent: "10" },
    });
    expect(emitter.list()).toHaveLength(1);
  });

  it("emits every step on the happy path", async () => {
    const mandate = buildTestMandate();
    const signature = await signMandate(ownerAccount, mandate);
    const result = await verifySwap({
      intent: buildTestIntent(),
      mandate,
      signature,
      agent: agentAccount.address,
      apiQuote: buildTestQuote(),
      onchainQuote: buildTestQuote(),
      calldata: buildV3SwapCalldata(),
      now: NOW,
    });
    expect(result.ok).toBe(true);
    const steps = result.trace.map((event) => event.step);
    for (const step of EXPECTED_STEPS) expect(steps).toContain(step);
    expect(result.trace.every((event) => event.verdict === "pass")).toBe(true);
    expect(result.trace.every((event) => typeof event.ts === "number")).toBe(true);
  });

  it("emits the failing step plus skips for every later step", async () => {
    const mandate = buildTestMandate();
    const signature = await signMandate(ownerAccount, mandate);
    const result = await verifySwap({
      intent: buildTestIntent(),
      mandate,
      signature: "0x1234" as `0x${string}`,
      agent: agentAccount.address,
      apiQuote: buildTestQuote(),
      onchainQuote: buildTestQuote(),
      calldata: buildV3SwapCalldata(),
      now: NOW,
    });
    expect(result.ok).toBe(false);
    const steps = result.trace.map((event) => event.step);
    for (const step of EXPECTED_STEPS) expect(steps).toContain(step);
    const mandateEvent = result.trace.find((event) => event.step === "mandate");
    expect(mandateEvent?.verdict).toBe("fail");
    expect(mandateEvent?.code).toBe("MANDATE_BAD_SIGNATURE");
    const signEvent = result.trace.find((event) => event.step === "sign");
    expect(signEvent?.verdict).toBe("skip");
  });
});
