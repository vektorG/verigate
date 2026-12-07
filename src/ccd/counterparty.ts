/**
 * Read-only counterparty badge checks.
 *
 * VeriGate can verify a Concordium counterparty carries a valid
 * Verified-by-Concordium badge before interacting. This module never builds,
 * signs, or submits a transaction and never accepts key material.
 */

import { CONCORDIUM_NETWORK } from "./config.js";
import type { ConcordiumMcpClient } from "./mcp.js";

export interface CounterpartyBadgeAgentVerdict {
  token_id?: string | number;
  token_address?: string | null;
  badge_valid?: boolean;
  issues?: unknown[];
  checks?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface CounterpartyAccountBadgesResult {
  account?: string;
  agent_count?: number;
  summary?: { valid?: number; invalid?: number };
  agents?: CounterpartyBadgeAgentVerdict[];
  [key: string]: unknown;
}

export interface CounterpartyBadgeTokenResult extends CounterpartyBadgeAgentVerdict {}

export interface ParsedTokenAddress {
  token_id?: string | number;
  token_id_u64?: string | number;
  [key: string]: unknown;
}

export interface CounterpartyBadgeProvider {
  /** Exact MCP `parse_token_address`; used to distinguish a token from an account. */
  parseTokenAddress?(tokenAddress: string): Promise<ParsedTokenAddress | null>;
  checkAccountBadges(ownerAccount: string): Promise<CounterpartyAccountBadgesResult>;
  checkBadge(id: string): Promise<CounterpartyBadgeTokenResult>;
}

export interface CounterpartyBadgeCheck {
  input: string;
  kind: "account" | "token";
  valid: boolean;
  badgeCount: number;
  reasons: string[];
  raw: unknown;
}

function issuesOf(verdict: CounterpartyBadgeAgentVerdict): string[] {
  return Array.isArray(verdict.issues)
    ? verdict.issues.map((issue) => (typeof issue === "string" ? issue : JSON.stringify(issue)))
    : [];
}

function tokenVerdict(input: string, badge: CounterpartyBadgeTokenResult): CounterpartyBadgeCheck {
  const reasons: string[] = [];
  if (badge.badge_valid !== true) reasons.push(`badge_valid=${String(badge.badge_valid)}`);
  if (badge.checks?.extension_conformant === false) {
    reasons.push("extension_conformant=false");
  }
  if (badge.checks?.verification_present === false) {
    reasons.push("verification_present=false");
  }
  const issues = issuesOf(badge);
  if (issues.length > 0) reasons.push(`issues: ${issues.join("; ")}`);
  return {
    input,
    kind: "token",
    valid: reasons.length === 0,
    badgeCount: 1,
    reasons,
    raw: badge,
  };
}

function accountVerdict(
  input: string,
  result: CounterpartyAccountBadgesResult,
): CounterpartyBadgeCheck {
  const agents = Array.isArray(result.agents) ? result.agents : [];
  const reasons: string[] = [];
  if (agents.length === 0) {
    reasons.push("no badge-bearing agents found for this account");
  }
  for (const agent of agents) {
    const label = String(agent.token_id ?? agent.token_address ?? "agent");
    if (agent.badge_valid !== true) {
      reasons.push(`${label}: badge_valid=${String(agent.badge_valid)}`);
    }
    const issues = issuesOf(agent);
    if (issues.length > 0) reasons.push(`${label}: issues: ${issues.join("; ")}`);
  }
  if ((result.summary?.invalid ?? 0) > 0) {
    reasons.push(`summary.invalid=${String(result.summary?.invalid)}`);
  }
  return {
    input,
    kind: "account",
    valid: reasons.length === 0,
    badgeCount: agents.length,
    reasons,
    raw: result,
  };
}

function looksLikeTokenAddress(value: string): boolean {
  // Concordium account addresses are Base58Check values around 50 chars long;
  // CIS-2 token addresses (e.g. `JyP9UgQ9qgJz4j5ahR1gb`) are much shorter.
  return value.length > 0 && value.length <= 40;
}

/**
 * Check an account (all owned agent badges) or a single badge token address.
 * Provider errors propagate; callers must treat them as a failed check.
 */
export async function checkCounterpartyAccount(
  accountOrToken: string,
  provider: CounterpartyBadgeProvider,
): Promise<CounterpartyBadgeCheck> {
  const input = accountOrToken.trim();
  if (input.length === 0) throw new Error("accountOrToken must not be empty");

  let kind: "account" | "token" = looksLikeTokenAddress(input) ? "token" : "account";
  if (provider.parseTokenAddress) {
    try {
      const parsed = await provider.parseTokenAddress(input);
      kind =
        parsed !== null && (parsed.token_id !== undefined || parsed.token_id_u64 !== undefined)
          ? "token"
          : "account";
    } catch {
      kind = "account";
    }
  }

  if (kind === "token") {
    return tokenVerdict(input, await provider.checkBadge(input));
  }
  return accountVerdict(input, await provider.checkAccountBadges(input));
}

/** Live read-only provider backed by the Concordium Agent Registry MCP. */
export function createMcpCounterpartyProvider(
  client: ConcordiumMcpClient,
  network: string = CONCORDIUM_NETWORK,
): CounterpartyBadgeProvider {
  return {
    async parseTokenAddress(tokenAddress) {
      return client.callReadTool<ParsedTokenAddress | null>("parse_token_address", {
        token_address: tokenAddress,
      });
    },
    async checkAccountBadges(ownerAccount) {
      return client.callReadTool<CounterpartyAccountBadgesResult>("check_account_badges", {
        network,
        owner_account: ownerAccount,
      });
    },
    async checkBadge(id) {
      return client.callReadTool<CounterpartyBadgeTokenResult>("check_badge", {
        network,
        id,
      });
    },
  };
}
