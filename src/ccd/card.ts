import { createHash } from "node:crypto";

import type { ConcordiumMcpClient } from "./mcp.js";
import { CONCORDIUM_NETWORK } from "./config.js";

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface AgentCard extends Record<string, unknown> {
  name?: string;
  description?: string;
  url?: string;
  version?: string;
  x402Support?: boolean;
  active?: boolean;
  capabilities?: Record<string, unknown>;
}

export interface BuildAgentCardArgs {
  name: string;
  description: string;
  agent_uri: string;
  owner_account: string;
  agent_wallet?: string | null;
  token_id?: string | number | null;
  version?: string;
  skills?: Array<{
    id: string;
    name: string;
    description: string;
    tags?: string[];
  }>;
  provider?: { organization: string; url?: string } | null;
  documentation_url?: string | null;
  external_reference?: {
    kind: "Cis8";
    namespace: string;
    identifier: string;
  } | null;
  services?: Record<string, string> | null;
}

export interface BuildAgentCardResult {
  network: string;
  agent_card_json: string;
  metadata_hash_hex: string;
  token_address: string | null;
  agent_uri: string;
  owner_account: string;
  notes?: string[];
}

/** Recursively sort object keys so the card bytes are reproducible. */
export function canonicalJson(value: unknown): string {
  return `${JSON.stringify(sortJson(value), null, 2)}\n`;
}

function sortJson(value: unknown): JsonValue {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("cannot canonicalise a non-finite number");
    return value;
  }
  if (Array.isArray(value)) return value.map((entry) => sortJson(entry));
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, JsonValue> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined) continue;
      sorted[key] = sortJson(entry);
    }
    return sorted;
  }
  throw new Error(`cannot canonicalise value of type ${typeof value}`);
}

export function sha256Hex(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The first pass is ERC-8004-shaped even though Concordium's builder omits these fields. */
export function applyFirstPassFields(card: AgentCard): AgentCard {
  return {
    ...card,
    x402Support: false,
    active: true,
  };
}

export async function buildAgentCard(
  client: ConcordiumMcpClient,
  args: BuildAgentCardArgs,
): Promise<BuildAgentCardResult> {
  return client.callBuildTool<BuildAgentCardResult>("build_agent_card", {
    network: CONCORDIUM_NETWORK,
    ...args,
  });
}

export interface BuildAgentBadgeArgs {
  card_json?: string | null;
  card_url?: string | null;
  owner_account: string;
  token_id?: string | number | null;
  agent_wallet?: string | null;
}

export interface BuildAgentBadgeResult {
  network: string;
  agent_card_json: string;
  metadata_hash_hex: string;
  token_address: string | null;
  notes?: string[];
}

export async function buildAgentBadge(
  client: ConcordiumMcpClient,
  args: BuildAgentBadgeArgs,
): Promise<BuildAgentBadgeResult> {
  return client.callBuildTool<BuildAgentBadgeResult>("build_agent_badge", {
    network: CONCORDIUM_NETWORK,
    ...args,
  });
}

export interface FetchedCard {
  url: string;
  status: number;
  bytes: Uint8Array;
  sha256: string;
}

/** Fetch the exact served response bytes; do not re-serialise JSON before hashing. */
export async function fetchCardBytes(url: string): Promise<FetchedCard> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`card fetch failed: HTTP ${response.status} at ${url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { url, status: response.status, bytes, sha256: sha256Hex(bytes) };
}
