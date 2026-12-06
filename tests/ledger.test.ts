import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SpendLedger } from "../src/core/ledger.js";

const TEST_ROOT = tmpdir();

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(TEST_ROOT, "mf-ledger-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("ledger", () => {
  it("persists spend across re-instantiation", () => {
    const first = new SpendLedger(dir, () => new Date("2026-12-03T12:00:00Z"));
    expect(first.getSpentToday()).toBe(0n);
    first.addSpend(123n);

    const restarted = new SpendLedger(dir, () => new Date("2026-12-03T23:59:59Z"));
    expect(restarted.getSpentToday()).toBe(123n);

    restarted.addSpend(7n);
    expect(new SpendLedger(dir, () => new Date("2026-12-03T23:59:59Z")).getSpentToday()).toBe(130n);
  });

  it("resets the daily view on UTC rollover without losing prior days", () => {
    let now = new Date("2026-12-03T23:00:00Z");
    const ledger = new SpendLedger(dir, () => now);

    ledger.addSpend(500n);
    expect(ledger.getSpentToday()).toBe(500n);

    now = new Date("2026-12-04T00:00:01Z");
    expect(ledger.getSpentToday()).toBe(0n);
    expect(ledger.getSpent("2026-12-03")).toBe(500n);

    ledger.addSpend(25n);
    expect(ledger.getSpentToday()).toBe(25n);
    expect(ledger.getSpent("2026-12-03")).toBe(500n);
  });

  it("rejects negative spend", () => {
    const ledger = new SpendLedger(dir, () => new Date("2026-12-03T12:00:00Z"));
    expect(() => ledger.addSpend(-1n)).toThrow(/non-negative/);
  });

  it("uses a UTC day key", () => {
    const ledger = new SpendLedger(dir, () => new Date("2026-12-03T23:30:00Z"));
    expect(ledger.todayKey()).toBe("2026-12-03");
  });
});
