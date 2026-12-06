import { z } from "zod";
import type { Address, Hex } from "viem";
import { AddressSchema, HexSchema } from "../types.js";

/**
 * Uniswap Trading API client.
 *
 * Schemas below are transcribed from the live OpenAPI document at
 * https://trade-api.gateway.uniswap.org/v1/api.json (retrieved 2026-12-03) and
 * validated against real `/v1/quote` and `/v1/swap` responses. See
 * `specs/DECISIONS.md` for the exact schema notes and source URLs.
 */

export const API_BASE_URL = "https://trade-api.gateway.uniswap.org" as const;
export const UNIVERSAL_ROUTER_VERSION_HEADER = "2.1.2" as const;
/** Six requests per second, per R11. */
export const DEFAULT_RATE_LIMIT_RPS = 6;
export const DEFAULT_MAX_QUOTE_RETRIES = 2;

const quantity = z.string().regex(/^(0x[0-9a-fA-F]+|[0-9]+)$/, "invalid quantity");

export const QuoteRequestSchema = z
  .object({
    tokenIn: AddressSchema,
    tokenOut: AddressSchema,
    tokenInChainId: z.number().int().positive(),
    tokenOutChainId: z.number().int().positive(),
    type: z.literal("EXACT_INPUT"),
    amount: z.string().regex(/^[0-9]+$/),
    swapper: AddressSchema,
    recipient: AddressSchema.optional(),
    slippageTolerance: z.number().min(0).max(100).optional(),
    autoSlippage: z.literal("DEFAULT").optional(),
    routingPreference: z.literal("BEST_PRICE"),
    protocols: z.tuple([z.literal("V3")]),
    permitAmount: z.enum(["EXACT", "FULL"]).optional(),
    urgency: z.enum(["NORMAL", "FAST", "URGENT"]).optional(),
    generatePermitAsTransaction: z.boolean().optional(),
    includeRouteCandidates: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.slippageTolerance !== undefined || value.autoSlippage !== undefined,
    { message: "one of slippageTolerance or autoSlippage is required" },
  );

export type QuoteRequest = z.infer<typeof QuoteRequestSchema>;

const TokenInRoute = z
  .object({
    address: AddressSchema,
    chainId: z.number().int().positive(),
    symbol: z.string().optional(),
    decimals: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

const PoolInRoute = z
  .object({
    type: z.string(),
    address: AddressSchema.optional(),
    tokenIn: TokenInRoute.optional(),
    tokenOut: TokenInRoute.optional(),
    fee: z.string().optional(),
    amountIn: z.string().optional(),
    amountOut: z.string().optional(),
  })
  .passthrough();

const QuoteInput = z
  .object({
    amount: z.string().regex(/^[0-9]+$/),
    token: AddressSchema,
    maximumAmount: z.string().optional(),
  })
  .passthrough();

const QuoteOutput = z
  .object({
    amount: z.string().regex(/^[0-9]+$/),
    token: AddressSchema,
    recipient: AddressSchema.optional(),
    minimumAmount: z.string().optional(),
  })
  .passthrough();

export const ClassicQuoteSchema = z
  .object({
    chainId: z.number().int().positive(),
    swapper: AddressSchema,
    tradeType: z.literal("EXACT_INPUT"),
    route: z.array(z.array(PoolInRoute)),
    input: QuoteInput,
    output: QuoteOutput,
    slippage: z.number().optional(),
    quoteId: z.string().optional(),
    txFailureReasons: z.array(z.unknown()).optional(),
  })
  .passthrough();

export type ClassicQuote = z.infer<typeof ClassicQuoteSchema>;

export const PermitDataSchema = z
  .object({
    domain: z.record(z.unknown()),
    types: z.record(z.unknown()),
    values: z.record(z.unknown()),
  })
  .passthrough();

export type PermitData = z.infer<typeof PermitDataSchema>;

export const TransactionRequestSchema = z
  .object({
    to: AddressSchema,
    from: AddressSchema.optional(),
    data: HexSchema,
    value: quantity,
    chainId: z.number().int().positive(),
    gasLimit: z.string().optional(),
    maxFeePerGas: z.string().optional(),
    maxPriorityFeePerGas: z.string().optional(),
    gasPrice: z.string().optional(),
  })
  .passthrough();

export type TransactionRequest = z.infer<typeof TransactionRequestSchema>;

export const QuoteResponseSchema = z
  .object({
    requestId: z.string().min(1),
    routing: z.string().min(1),
    quote: ClassicQuoteSchema,
    permitData: PermitDataSchema.nullable().optional(),
    permitTransaction: TransactionRequestSchema.nullable().optional(),
    swapTransaction: TransactionRequestSchema.nullable().optional(),
    isTokenApprovalApplicable: z.boolean().optional(),
  })
  .passthrough();

export type QuoteResponse = z.infer<typeof QuoteResponseSchema>;

export const SwapRequestSchema = z
  .object({
    quote: ClassicQuoteSchema,
    signature: z.string().optional(),
    permitData: PermitDataSchema.optional(),
    refreshGasPrice: z.boolean().optional(),
    simulateTransaction: z.boolean().optional(),
    safetyMode: z.literal("SAFE").optional(),
    deadline: z.number().int().positive().optional(),
    urgency: z.enum(["NORMAL", "FAST", "URGENT"]).optional(),
  })
  .strict();

export type SwapRequest = z.infer<typeof SwapRequestSchema>;

export const SwapResponseSchema = z
  .object({
    requestId: z.string().min(1),
    swap: TransactionRequestSchema.extend({
      from: AddressSchema.optional(),
    }).passthrough(),
    gasFee: z.string().optional(),
  })
  .passthrough();

export type SwapResponse = z.infer<typeof SwapResponseSchema>;

export class UniswapApiError extends Error {
  readonly status: number;
  readonly errorCode: string | undefined;
  readonly detail: string | undefined;
  readonly requestId: string | undefined;
  readonly retryable: boolean;

  constructor(input: {
    message: string;
    status: number;
    errorCode?: string;
    detail?: string;
    requestId?: string;
    retryable: boolean;
  }) {
    // Never include the API key or request headers in the message.
    super(input.message);
    this.name = "UniswapApiError";
    this.status = input.status;
    this.errorCode = input.errorCode;
    this.detail = input.detail;
    this.requestId = input.requestId;
    this.retryable = input.retryable;
  }
}

export interface UniswapApiClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Minimum spacing between requests. 6 RPS => 1000/6 ms. */
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxQuoteRetries?: number;
  /** Base backoff for quote retries, doubled per attempt. */
  retryBackoffMs?: number;
  /**
   * Retry predicate. Defaults to 429, 5xx, and network errors. Only used for
   * quote reads; `/v1/swap` is never retried.
   */
  shouldRetry?: (error: UniswapApiError) => boolean;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function parseErrorBody(text: string): {
  errorCode?: string;
  detail?: string;
  requestId?: string;
} {
  try {
    const parsed = JSON.parse(text) as {
      errorCode?: unknown;
      detail?: unknown;
      requestId?: unknown;
    };
    return {
      ...(typeof parsed.errorCode === "string"
        ? { errorCode: parsed.errorCode }
        : {}),
      ...(typeof parsed.detail === "string" ? { detail: parsed.detail } : {}),
      ...(typeof parsed.requestId === "string"
        ? { requestId: parsed.requestId }
        : {}),
    };
  } catch {
    return { detail: text.slice(0, 500) };
  }
}

/**
 * Serialized token-bucket limiter. `nextAllowed` advances by the minimum
 * interval for every request, so concurrent callers cannot exceed 6 RPS.
 */
class RateLimiter {
  private nextAllowed = 0;
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly minIntervalMs: number,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  async acquire(): Promise<void> {
    const run = this.tail.then(async () => {
      const current = this.now();
      const wait = Math.max(0, this.nextAllowed - current);
      if (wait > 0) await this.sleep(wait);
      const started = this.now();
      this.nextAllowed = Math.max(current, started, this.nextAllowed) + this.minIntervalMs;
    });
    this.tail = run.catch(() => undefined);
    await run;
  }
}

export class UniswapApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxQuoteRetries: number;
  private readonly retryBackoffMs: number;
  private readonly shouldRetry: (error: UniswapApiError) => boolean;
  private readonly limiter: RateLimiter;

  constructor(private readonly options: UniswapApiClientOptions) {
    if (options.apiKey.trim() === "") {
      throw new Error("UniswapApiClient: apiKey is required");
    }
    this.baseUrl = (options.baseUrl ?? API_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.maxQuoteRetries =
      options.maxQuoteRetries ?? DEFAULT_MAX_QUOTE_RETRIES;
    this.retryBackoffMs = options.retryBackoffMs ?? 250;
    this.shouldRetry =
      options.shouldRetry ??
      ((error) =>
        error.status === 429 || error.status >= 500 || error.status === 0);
    this.limiter = new RateLimiter(
      options.minIntervalMs ?? 1000 / DEFAULT_RATE_LIMIT_RPS,
      options.now ?? (() => Date.now()),
      this.sleep,
    );
  }

  /** POST /v1/quote. Idempotent read: retried at most twice with backoff. */
  async quote(request: QuoteRequest): Promise<QuoteResponse> {
    const body = QuoteRequestSchema.parse(request);
    const raw = await this.postWithRetry("/v1/quote", body);
    return QuoteResponseSchema.parse(raw);
  }

  /** POST /v1/swap. Never retried (R11). */
  async swap(request: SwapRequest): Promise<SwapResponse> {
    const body = SwapRequestSchema.parse(request);
    const raw = await this.postOnce("/v1/swap", body);
    return SwapResponseSchema.parse(raw);
  }

  private async postWithRetry(
    path: string,
    body: unknown,
  ): Promise<unknown> {
    let attempt = 0;
    for (;;) {
      try {
        return await this.postOnce(path, body);
      } catch (error) {
        if (!(error instanceof UniswapApiError)) throw error;
        if (attempt >= this.maxQuoteRetries || !this.shouldRetry(error)) {
          throw error;
        }
        const backoff = this.retryBackoffMs * 2 ** attempt;
        attempt += 1;
        await this.sleep(backoff);
      }
    }
  }

  private async postOnce(path: string, body: unknown): Promise<unknown> {
    await this.limiter.acquire();
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "x-api-key": this.options.apiKey,
          "content-type": "application/json",
          accept: "application/json",
          "x-universal-router-version": UNIVERSAL_ROUTER_VERSION_HEADER,
        },
        body: JSON.stringify(body),
      });
    } catch (error) {
      throw new UniswapApiError({
        message: `Uniswap API ${path} network error`,
        status: 0,
        detail: error instanceof Error ? error.message : String(error),
        retryable: true,
      });
    }

    const text = await response.text();
    if (!response.ok) {
      const parsed = parseErrorBody(text);
      const retryable =
        response.status === 429 || response.status >= 500;
      throw new UniswapApiError({
        message: `Uniswap API ${path} returned ${response.status}${
          parsed.errorCode !== undefined ? ` ${parsed.errorCode}` : ""
        }`,
        status: response.status,
        ...parsed,
        retryable,
      });
    }

    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new UniswapApiError({
        message: `Uniswap API ${path} returned invalid JSON`,
        status: response.status,
        detail: error instanceof Error ? error.message : String(error),
        retryable: false,
      });
    }
  }
}

/** Normalize a decimal or 0x-prefixed quantity string to bigint. */
export function parseQuantity(value: string, field: string): bigint {
  if (/^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
  if (/^[0-9]+$/.test(value)) return BigInt(value);
  throw new Error(`${field}: invalid quantity ${value}`);
}

/** Extract the V3 hops from a classic quote's first route. */
export function v3Hops(
  quote: ClassicQuote,
): { tokenIn: Address; tokenOut: Address; fee: number; amountIn: bigint; amountOut: bigint }[] {
  const route = quote.route[0];
  if (route === undefined) return [];
  return route
    .filter((pool) => pool.type === "v3-pool")
    .map((pool, index) => {
      if (
        pool.address === undefined ||
        pool.tokenIn === undefined ||
        pool.tokenOut === undefined ||
        pool.fee === undefined ||
        pool.amountIn === undefined ||
        pool.amountOut === undefined
      ) {
        throw new Error(`quote route hop ${index} is missing V3 fields`);
      }
      return {
        tokenIn: pool.tokenIn.address,
        tokenOut: pool.tokenOut.address,
        fee: Number.parseInt(pool.fee, 10),
        amountIn: BigInt(pool.amountIn),
        amountOut: BigInt(pool.amountOut),
      };
    });
}

/** Convenience type guard for the calldata field. */
export function isHex(value: string): value is Hex {
  return /^0x[0-9a-fA-F]*$/.test(value) && value.length % 2 === 0;
}
