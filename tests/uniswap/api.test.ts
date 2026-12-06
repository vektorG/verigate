import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Address } from "viem";
import {
  QuoteRequestSchema,
  QuoteResponseSchema,
  SwapResponseSchema,
  UniswapApiClient,
  UniswapApiError,
  v3Hops,
  type QuoteRequest,
} from "../../src/uniswap/api.js";
import { UNIVERSAL_ROUTER_2_1_2, USDC, WETH } from "../../src/config.js";

const quoteFixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/quote.json", import.meta.url),
    "utf8",
  ),
) as unknown;
const swapFixture = JSON.parse(
  readFileSync(new URL("./fixtures/swap.json", import.meta.url), "utf8"),
) as unknown;

const request: QuoteRequest = {
  tokenIn: USDC as Address,
  tokenOut: WETH as Address,
  tokenInChainId: 11155111,
  tokenOutChainId: 11155111,
  type: "EXACT_INPUT",
  amount: "1000000",
  swapper: "0x55e6b3638fF4191dC5824120103Ebe90aA2388f6",
  recipient: "0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f",
  slippageTolerance: 0.5,
  routingPreference: "BEST_PRICE",
  protocols: ["V3"],
  permitAmount: "EXACT",
  urgency: "NORMAL",
  generatePermitAsTransaction: true,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("uniswap api schemas", () => {
  it("parses a real /v1/quote response", () => {
    const parsed = QuoteResponseSchema.parse(quoteFixture);
    expect(parsed.quote.output.amount).toBe("21154552421322");
    expect(parsed.quote.output.minimumAmount).toBe("21048779659215");
    expect(parsed.quote.tradeType).toBe("EXACT_INPUT");
    expect(parsed.quote.route[0]?.[0]?.fee).toBe("100");
    const hops = v3Hops(parsed.quote);
    expect(hops).toHaveLength(1);
    expect(hops[0]?.tokenIn.toLowerCase()).toBe(USDC.toLowerCase());
    expect(hops[0]?.tokenOut.toLowerCase()).toBe(WETH.toLowerCase());
  });

  it("parses a real /v1/swap response", () => {
    const parsed = SwapResponseSchema.parse(swapFixture);
    expect(parsed.swap.to.toLowerCase()).toBe(
      UNIVERSAL_ROUTER_2_1_2.toLowerCase(),
    );
    expect(parsed.swap.value).toBe("0x00");
    expect(parsed.swap.chainId).toBe(11155111);
    expect(parsed.swap.data.length).toBeGreaterThan(100);
  });

  it("rejects a quote missing required fields", () => {
    const broken = structuredClone(quoteFixture) as Record<string, unknown>;
    delete (broken as { quote?: unknown }).quote;
    expect(() => QuoteResponseSchema.parse(broken)).toThrow();
  });

  it("rejects UniswapX or non-V3 protocols in the request", () => {
    expect(() =>
      QuoteRequestSchema.parse({ ...request, protocols: ["UNISWAPX"] }),
    ).toThrow();
    expect(() =>
      QuoteRequestSchema.parse({
        ...request,
        routingPreference: "FASTEST",
      }),
    ).toThrow();
  });
});

describe("uniswap api client", () => {
  it("enforces 6 RPS across concurrent quote reads", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const client = new UniswapApiClient({
      apiKey: "test-key",
      fetchImpl: async () => jsonResponse(quoteFixture),
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
      minIntervalMs: 1000 / 6,
    });

    await Promise.all([
      client.quote(request),
      client.quote(request),
      client.quote(request),
    ]);

    expect(sleeps.length).toBeGreaterThanOrEqual(2);
    expect(now).toBeGreaterThanOrEqual((2 * 1000) / 6 - 1);
  });

  it("retries quote reads on 5xx, at most twice", async () => {
    let calls = 0;
    const client = new UniswapApiClient({
      apiKey: "test-key",
      fetchImpl: async () => {
        calls += 1;
        return calls === 1
          ? jsonResponse({ errorCode: "InternalErr" }, 500)
          : jsonResponse(quoteFixture);
      },
      sleep: async () => undefined,
    });
    const response = await client.quote(request);
    expect(response.quote.output.amount).toBe("21154552421322");
    expect(calls).toBe(2);
  });

  it("never retries /v1/swap", async () => {
    let calls = 0;
    const client = new UniswapApiClient({
      apiKey: "test-key",
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({ errorCode: "InternalErr" }, 500);
      },
      sleep: async () => undefined,
    });
    await expect(
      client.swap({ quote: (quoteFixture as { quote: never }).quote }),
    ).rejects.toBeInstanceOf(UniswapApiError);
    expect(calls).toBe(1);
  });

  it("never includes the API key in errors", async () => {
    const secret = "super-secret-api-key";
    const client = new UniswapApiClient({
      apiKey: secret,
      fetchImpl: async () =>
        jsonResponse({ errorCode: "Unauthorized", detail: "nope" }, 401),
      sleep: async () => undefined,
    });
    try {
      await client.quote(request);
      throw new Error("expected a rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(UniswapApiError);
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
