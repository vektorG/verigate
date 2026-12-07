import { z } from "zod";
import type { Address } from "viem";

/** 0x-prefixed 20-byte EVM address. */
export const AddressSchema = z.custom<Address>(
  (value) =>
    typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value),
  { message: "invalid EVM address" },
);

export const Uint256Schema = z.bigint().nonnegative();
export const Uint64Schema = z
  .bigint()
  .nonnegative()
  .max(18_446_744_073_709_551_615n, "uint64 overflow");

export const HexSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]*$/, "invalid hex string")
  .refine((value) => value.length % 2 === 0, "hex string must have even length");

// ---------------------------------------------------------------------------
// ReasonCode (exact strings, fail-closed)
// ---------------------------------------------------------------------------

export const REASON_CODES = [
  "MANDATE_BAD_SIGNATURE",
  "MANDATE_EXPIRED",
  "MANDATE_AGENT_MISMATCH",
  "EXCEEDS_MAX_IN",
  "BELOW_MIN_OUT",
  "UNALLOWED_TOKEN",
  "UNALLOWED_ROUTER",
  "UNALLOWED_RECIPIENT",
  "DAILY_CAP",
  "DEADLINE_PASSED",
  "SLIPPAGE_FLOOR_TAMPERED",
  "SLIPPAGE_FIELD_MISSING",
  "QUOTE_DIVERGENCE",
  "DECODE_FAILED",
  "UNALLOWED_COMMAND",
  "UNALLOWED_FEE_TIER",
  "UNALLOWED_CHAIN",
  "UNALLOWED_VALUE",
  // Concordium identity gate (TASK-01). Kept in sync with
  // `IDENTITY_VERDICT_CODES` in src/ccd/gate.ts so traces can carry them.
  "IDENTITY_VERIFIED",
  "IDENTITY_REVOKED",
  "CARD_HASH_MISMATCH",
  "BADGE_INVALID",
  "KEY_NOT_BOUND",
] as const;

export const ReasonCodeSchema = z.enum(REASON_CODES);
export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

// ---------------------------------------------------------------------------
// EIP-712 mandate
// ---------------------------------------------------------------------------

export const MandateSchema = z.object({
  owner: AddressSchema,
  agent: AddressSchema,
  tokenIn: AddressSchema,
  tokenOut: AddressSchema,
  maxAmountIn: Uint256Schema,
  minAmountOut: Uint256Schema,
  allowedRouter: AddressSchema,
  recipient: AddressSchema,
  deadline: Uint64Schema,
  nonce: Uint256Schema,
});

export type Mandate = z.infer<typeof MandateSchema>;

// ---------------------------------------------------------------------------
// Swap intent + quotes
// ---------------------------------------------------------------------------

export const SwapIntentSchema = z.object({
  tokenIn: AddressSchema,
  tokenOut: AddressSchema,
  amountIn: Uint256Schema,
  minAmountOut: Uint256Schema,
  recipient: AddressSchema,
  router: AddressSchema,
  deadline: Uint64Schema,
});

export type SwapIntent = z.infer<typeof SwapIntentSchema>;

export const QuoteSchema = z.object({
  tokenIn: AddressSchema,
  tokenOut: AddressSchema,
  amountIn: Uint256Schema,
  amountOut: Uint256Schema,
  source: z.string().optional(),
});

export type Quote = z.infer<typeof QuoteSchema>;

// ---------------------------------------------------------------------------
// Trace + verdict
// ---------------------------------------------------------------------------

export const TraceVerdictSchema = z.enum(["pass", "fail", "skip"]);
export type TraceVerdict = z.infer<typeof TraceVerdictSchema>;

export const TraceEventSchema = z.object({
  ts: z.number().int().nonnegative(),
  step: z.string().min(1),
  verdict: TraceVerdictSchema,
  code: ReasonCodeSchema.optional(),
  details: z.record(z.unknown()).optional(),
});

export type TraceEvent = z.infer<typeof TraceEventSchema>;

export const VerdictSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    trace: z.array(TraceEventSchema),
  }),
  z.object({
    ok: z.literal(false),
    code: ReasonCodeSchema,
    details: z.string(),
    trace: z.array(TraceEventSchema),
  }),
]);

export type Verdict = z.infer<typeof VerdictSchema>;
