import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_DATA_DIR, LEDGER_FILENAME } from "../config.js";

export type LedgerState = Record<string, string>;

function isLedgerState(value: unknown): value is LedgerState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(
    (entry) => typeof entry === "string" && /^\d+$/.test(entry),
  );
}

/**
 * Persistent daily spend ledger (R7).
 *
 * File shape: `{ "YYYY-MM-DD": "<base units>" }`, keyed by UTC calendar day.
 * State is read from disk on every query, so process restarts do not reset the
 * cap. `addSpend` writes atomically; callers must only invoke it after a
 * successful on-chain execution.
 */
export class SpendLedger {
  private readonly filePath: string;

  constructor(
    dataDir: string = process.env.DATA_DIR || DEFAULT_DATA_DIR,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.filePath = resolve(join(dataDir, LEDGER_FILENAME));
  }

  get path(): string {
    return this.filePath;
  }

  /** UTC calendar day for the injected clock, e.g. "2026-12-03". */
  todayKey(): string {
    return this.clock().toISOString().slice(0, 10);
  }

  getSpent(day: string = this.todayKey()): bigint {
    const state = this.readState();
    const raw = state[day];
    return raw === undefined ? 0n : BigInt(raw);
  }

  getSpentToday(): bigint {
    return this.getSpent(this.todayKey());
  }

  /** Add base-unit spend for the current UTC day and persist it. */
  addSpend(amount: bigint, day: string = this.todayKey()): bigint {
    if (amount < 0n) {
      throw new Error("SpendLedger.addSpend: amount must be non-negative");
    }
    const state = this.readState();
    const next = (state[day] === undefined ? 0n : BigInt(state[day]!)) + amount;
    state[day] = next.toString();
    this.writeState(state);
    return next;
  }

  private readState(): LedgerState {
    if (!existsSync(this.filePath)) return {};
    const raw = readFileSync(this.filePath, "utf8").trim();
    if (raw === "") return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(
        `SpendLedger: corrupt ledger ${this.filePath}: ${(error as Error).message}`,
      );
    }
    if (!isLedgerState(parsed)) {
      throw new Error(`SpendLedger: invalid ledger shape in ${this.filePath}`);
    }
    return parsed;
  }

  private writeState(state: LedgerState): void {
    const dir = resolve(this.filePath, "..");
    mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    renameSync(tmp, this.filePath);
  }
}
