import { describe, expect, it, vi } from "vitest";

import {
  ConcordiumMcpClient,
  McpError,
  parseMcpResponseBody,
  type FetchLike,
} from "../../src/ccd/mcp.js";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function toolResult(payload: unknown): Response {
  return jsonResponse({
    jsonrpc: "2.0",
    id: 1,
    result: {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      isError: false,
    },
  });
}

describe("Concordium MCP client", () => {
  it("parses plain JSON responses", () => {
    const parsed = parseMcpResponseBody('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}');
    expect(parsed.result?.ok).toBe(true);
  });

  it("parses SSE data responses", () => {
    const parsed = parseMcpResponseBody(
      'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n',
    );
    expect(parsed.result?.ok).toBe(true);
  });

  it("retries reads on 429 using Retry-After", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchImpl = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "slow down" } }, 429, { "retry-after": "0" }))
      .mockResolvedValueOnce(toolResult({ value: 42 }));

    const client = new ConcordiumMcpClient({
      endpoint: "https://example.test/mcp",
      fetchImpl,
      maxAttempts: 3,
      sleep,
    });

    await expect(client.callReadTool("agent_of", { token_id: 1 })).resolves.toEqual({
      value: 42,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("does not retry builders or submitted-transaction-adjacent calls", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchImpl = vi
      .fn<FetchLike>()
      .mockResolvedValue(jsonResponse({ error: { message: "slow down" } }, 429));

    const client = new ConcordiumMcpClient({
      endpoint: "https://example.test/mcp",
      fetchImpl,
      maxAttempts: 3,
      sleep,
    });

    await expect(client.callBuildTool("build_register", {})).rejects.toBeInstanceOf(McpError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("surfaces JSON-RPC errors and isError results", async () => {
    const rpcErrorClient = new ConcordiumMcpClient({
      endpoint: "https://example.test/mcp",
      fetchImpl: vi.fn<FetchLike>().mockResolvedValue(
        jsonResponse({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "bad params" } }),
      ),
    });
    await expect(rpcErrorClient.callReadTool("agent_of", {})).rejects.toThrow(/bad params/);

    const isErrorClient = new ConcordiumMcpClient({
      endpoint: "https://example.test/mcp",
      fetchImpl: vi.fn<FetchLike>().mockResolvedValue(
        jsonResponse({
          jsonrpc: "2.0",
          id: 1,
          result: { content: [{ type: "text", text: "boom" }], isError: true },
        }),
      ),
    });
    await expect(isErrorClient.callReadTool("agent_of", {})).rejects.toThrow(/isError: boom/);
  });
});
