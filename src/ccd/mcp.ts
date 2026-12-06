/**
 * Minimal JSON-RPC 2.0 client for the hosted Concordium Agent Registry MCP.
 *
 * Reads may be retried on HTTP 429 using Retry-After. Transaction submission is
 * NOT part of this client: submitted transactions go through the gRPC wallet,
 * which never retries automatically.
 */

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface McpClientOptions {
  endpoint: string;
  fetchImpl?: FetchLike;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface McpToolCallOptions {
  /** Retry only for idempotent reads/builders; never use for a submitted tx. */
  retry?: boolean;
}

interface McpContentBlock {
  type?: string;
  text?: string;
}

interface McpJsonRpcResponse {
  jsonrpc?: string;
  id?: string | number | null;
  result?: {
    content?: McpContentBlock[];
    isError?: boolean;
    [key: string]: unknown;
  };
  error?: {
    code?: number;
    message?: string;
    data?: unknown;
  };
}

const DEFAULT_MAX_ATTEMPTS = 5;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Parse either a plain JSON body or an SSE "data:" response. */
export function parseMcpResponseBody(text: string): McpJsonRpcResponse {
  const trimmed = text.trim();
  if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) {
      throw new Error("MCP response was SSE but contained no data lines");
    }
    return JSON.parse(dataLines.join("\n")) as McpJsonRpcResponse;
  }
  return JSON.parse(trimmed) as McpJsonRpcResponse;
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
}

export class McpError extends Error {
  readonly status: number | undefined;
  readonly code: number | undefined;
  readonly data: unknown;

  constructor(
    message: string,
    options: { status?: number | undefined; code?: number | undefined; data?: unknown } = {},
  ) {
    super(message);
    this.name = "McpError";
    this.status = options.status;
    this.code = options.code;
    this.data = options.data;
  }
}

export class ConcordiumMcpClient {
  private readonly endpoint: string;
  private readonly fetchImpl: FetchLike;
  private readonly maxAttempts: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private nextId = 1;

  constructor(options: McpClientOptions) {
    this.endpoint = options.endpoint;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
    this.sleep = options.sleep ?? defaultSleep;
  }

  async callReadTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
    return this.callTool<T>(name, args, { retry: true });
  }

  async callBuildTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
    return this.callTool<T>(name, args, { retry: false });
  }

  async callTool<T>(
    name: string,
    args: Record<string, unknown>,
    options: McpToolCallOptions = {},
  ): Promise<T> {
    const attempts = options.retry === true ? this.maxAttempts : 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const id = this.nextId++;
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });

      if (response.status === 429 && attempt < attempts) {
        const waitMs =
          retryAfterMs(response.headers.get("retry-after")) ?? 500 * 2 ** (attempt - 1);
        await this.sleep(waitMs);
        continue;
      }

      const text = await response.text();
      let body: McpJsonRpcResponse;
      try {
        body = parseMcpResponseBody(text);
      } catch (error) {
        throw new McpError(
          `MCP ${name} returned non-JSON response (HTTP ${response.status}): ${text.slice(0, 300)}`,
          { status: response.status, data: error },
        );
      }

      if (body.error) {
        throw new McpError(body.error.message ?? `MCP ${name} JSON-RPC error`, {
          status: response.status,
          code: body.error.code,
          data: body.error.data,
        });
      }
      if (!response.ok) {
        throw new McpError(`MCP ${name} failed with HTTP ${response.status}`, {
          status: response.status,
          data: body,
        });
      }
      if (!body.result) {
        throw new McpError(`MCP ${name} returned no result`, {
          status: response.status,
          data: body,
        });
      }
      if (body.result.isError === true) {
        const detail = body.result.content?.map((item) => item.text ?? "").join("\n") ?? "";
        throw new McpError(`MCP ${name} reported isError: ${detail}`, {
          status: response.status,
          data: body.result,
        });
      }

      const textBlock = body.result.content?.find((item) => item.type === "text");
      if (!textBlock?.text) {
        return body.result as unknown as T;
      }
      try {
        return JSON.parse(textBlock.text) as T;
      } catch {
        return textBlock.text as unknown as T;
      }
    }

    throw new McpError(`MCP ${name} exhausted ${attempts} attempts`, { data: lastError });
  }

  /** Convenience wrapper for tools/list; kept for discovery and diagnostics. */
  async listTools<T>(): Promise<T> {
    const id = this.nextId++;
    const response = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/list", params: {} }),
    });
    const body = parseMcpResponseBody(await response.text()) as McpJsonRpcResponse & {
      result?: { tools?: T };
    };
    if (body.error) throw new McpError(body.error.message ?? "tools/list failed");
    if (!body.result?.tools) throw new McpError("tools/list returned no tools");
    return body.result.tools;
  }
}
