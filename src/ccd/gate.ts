/**
 * Deterministic pre-sign identity gate.
 *
 * The gate runs before any EVM transaction can be signed. It reads only public
 * Concordium state through an injectable provider, so offline tests can use
 * fixtures and the live script uses the hosted MCP client. No private key is
 * accepted, stored, logged, or returned here.
 */

import { CIS8_CONTRACT, CONCORDIUM_NETWORK } from "./config.js";
import type { ConcordiumMcpClient } from "./mcp.js";

export const IDENTITY_NAMESPACE = "eip155:11155111" as const;
export const IDENTITY_SIGNING_KEY_TYPE = "secp256k1-uncompressed" as const;

export const IDENTITY_VERDICT_CODES = [
  "IDENTITY_VERIFIED",
  "IDENTITY_REVOKED",
  "CARD_HASH_MISMATCH",
  "BADGE_INVALID",
  "KEY_NOT_BOUND",
] as const;

export type IdentityVerdictCode = (typeof IDENTITY_VERDICT_CODES)[number];

export interface IdentityGateInput {
  signingEvmAddress: string;
  /** 65-byte raw uncompressed secp256k1 public key, with or without 0x. */
  signingPublicKeyHex: string;
  agentTokenId: string | number;
  namespace: typeof IDENTITY_NAMESPACE;
}

export interface IdentityExternalKey {
  namespace: string;
  key_type: string;
  public_key_hex: string;
}

export interface IdentityExternalReference {
  contract_address: { index: number; subindex: number };
  kind: "Cis8";
  key: IdentityExternalKey;
}

export interface IdentityAgentRecord {
  token_id?: string | number;
  token_id_u64?: number;
  token_address?: string | null;
  owner_account?: string | null;
  status?: string | null;
  [key: string]: unknown;
}

export interface IdentityActiveResult {
  active?: boolean;
  status?: string | null;
  exists?: boolean;
}

export interface IdentityCardResult {
  match?: boolean | null;
  on_chain_uri?: string | null;
  on_chain_hash_hex?: string | null;
  fetched?: {
    http_status?: number;
    byte_length?: number;
    sha256_hex?: string;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

export interface IdentityBadgeResult {
  token_address?: string | null;
  badge_valid?: boolean;
  extension_conformant?: boolean;
  verification_present?: boolean;
  issues?: unknown[];
  checks?: {
    extension_conformant?: boolean;
    verification_present?: boolean;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

export interface IdentityKeyRegistration {
  owner?: string | null;
  status?: string | null;
  proof_scheme?: string | null;
  [key: string]: unknown;
}

/**
 * Read-only dependency surface. Every method maps to one MCP read tool; no
 * method can build, sign, or submit a transaction.
 */
export interface IdentityReadProvider {
  isActive(tokenId: string): Promise<IdentityActiveResult>;
  verifyAgentCard(tokenId: string): Promise<IdentityCardResult>;
  getAgent(tokenId: string): Promise<IdentityAgentRecord | null>;
  checkBadge(tokenAddress: string): Promise<IdentityBadgeResult>;
  ownerOfKey(key: IdentityExternalKey): Promise<IdentityKeyRegistration | null>;
  agentByExternalReference(
    reference: IdentityExternalReference,
  ): Promise<IdentityAgentRecord | null>;
}

export interface IdentitySnapshot {
  network: string;
  namespace: string;
  agentTokenId: string;
  signingEvmAddress: string;
  signingPublicKeyHex: string;
  isActive: boolean | null;
  status: string | null;
  cardMatch: boolean | null;
  cardOnChainHash: string | null;
  cardFetchedHash: string | null;
  tokenAddress: string | null;
  agentOwnerAccount: string | null;
  badgeValid: boolean | null;
  extensionConformant: boolean | null;
  verificationPresent: boolean | null;
  badgeIssues: string[];
  keyOwner: string | null;
  keyStatus: string | null;
  externalReferenceTokenId: string | null;
  checks: {
    active: boolean;
    card: boolean;
    badge: boolean;
    binding: boolean;
  };
}

export interface IdentityGateResult {
  allowed: boolean;
  code: IdentityVerdictCode;
  reasons: string[];
  snapshot: IdentitySnapshot;
}

function normalisePublicKey(value: string): string {
  return value.replace(/^0x/i, "").toLowerCase();
}

function tokenIdString(value: string | number): string {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("agentTokenId must be a non-negative safe integer");
    }
    return String(value);
  }
  if (!/^\d+$/.test(value)) {
    throw new Error("agentTokenId must be a decimal string");
  }
  return value;
}

function recordTokenId(record: IdentityAgentRecord | null): string | null {
  if (record === null) return null;
  if (record.token_id !== undefined) return String(record.token_id);
  if (record.token_id_u64 !== undefined) return String(record.token_id_u64);
  return null;
}

function errorReason(label: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${label} failed: ${message}`;
}

function sameString(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === "string" && typeof b === "string" && a === b;
}

/**
 * Run the four identity checks in strict order. The first failing check wins.
 * Provider failures are treated as failures of the check in progress (fail
 * closed), never as a pass.
 */
export async function verifyIdentityGate(
  input: IdentityGateInput,
  provider: IdentityReadProvider,
): Promise<IdentityGateResult> {
  const agentTokenId = tokenIdString(input.agentTokenId);
  const signingPublicKeyHex = normalisePublicKey(input.signingPublicKeyHex);
  const snapshot: IdentitySnapshot = {
    network: CONCORDIUM_NETWORK,
    namespace: input.namespace,
    agentTokenId,
    signingEvmAddress: input.signingEvmAddress,
    signingPublicKeyHex,
    isActive: null,
    status: null,
    cardMatch: null,
    cardOnChainHash: null,
    cardFetchedHash: null,
    tokenAddress: null,
    agentOwnerAccount: null,
    badgeValid: null,
    extensionConformant: null,
    verificationPresent: null,
    badgeIssues: [],
    keyOwner: null,
    keyStatus: null,
    externalReferenceTokenId: null,
    checks: { active: false, card: false, badge: false, binding: false },
  };

  const finish = (
    allowed: boolean,
    code: IdentityVerdictCode,
    reasons: string[],
  ): IdentityGateResult => ({ allowed, code, reasons, snapshot });

  if (input.namespace !== IDENTITY_NAMESPACE) {
    return finish(false, "KEY_NOT_BOUND", [
      `unsupported identity namespace ${input.namespace}; expected ${IDENTITY_NAMESPACE}`,
    ]);
  }
  if (
    signingPublicKeyHex.length !== 130 ||
    !signingPublicKeyHex.startsWith("04") ||
    !/^[0-9a-f]{130}$/.test(signingPublicKeyHex)
  ) {
    return finish(false, "KEY_NOT_BOUND", [
      "signingPublicKeyHex must be a 65-byte uncompressed secp256k1 key (130 hex chars starting 04)",
    ]);
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(input.signingEvmAddress)) {
    return finish(false, "KEY_NOT_BOUND", [
      `signingEvmAddress ${input.signingEvmAddress} is not a 20-byte EVM address`,
    ]);
  }

  // --- 1. is_active -------------------------------------------------------
  let active: IdentityActiveResult;
  try {
    active = await provider.isActive(agentTokenId);
  } catch (error) {
    return finish(false, "IDENTITY_REVOKED", [errorReason("is_active", error)]);
  }
  snapshot.isActive = active.active === true;
  snapshot.status = active.status ?? null;
  if (active.active !== true) {
    return finish(false, "IDENTITY_REVOKED", [
      `is_active(${agentTokenId}) returned active=${String(active.active)} status=${String(
        active.status ?? "null",
      )}`,
    ]);
  }
  snapshot.checks.active = true;

  // --- 2. verify_agent_card ----------------------------------------------
  let card: IdentityCardResult;
  try {
    card = await provider.verifyAgentCard(agentTokenId);
  } catch (error) {
    return finish(false, "CARD_HASH_MISMATCH", [errorReason("verify_agent_card", error)]);
  }
  snapshot.cardMatch = card.match ?? null;
  snapshot.cardOnChainHash = card.on_chain_hash_hex ?? null;
  snapshot.cardFetchedHash = card.fetched?.sha256_hex ?? null;
  if (card.match !== true) {
    return finish(false, "CARD_HASH_MISMATCH", [
      `verify_agent_card(${agentTokenId}) returned match=${String(
        card.match ?? "null",
      )}; on-chain=${String(snapshot.cardOnChainHash)} fetched=${String(
        snapshot.cardFetchedHash,
      )}`,
    ]);
  }
  snapshot.checks.card = true;

  // --- 3. check_badge -----------------------------------------------------
  let agent: IdentityAgentRecord | null;
  try {
    agent = await provider.getAgent(agentTokenId);
  } catch (error) {
    return finish(false, "BADGE_INVALID", [errorReason("agent_of", error)]);
  }
  snapshot.agentOwnerAccount = agent?.owner_account ?? null;
  snapshot.tokenAddress = agent?.token_address ?? null;
  if (!agent || typeof agent.token_address !== "string" || agent.token_address.length === 0) {
    return finish(false, "BADGE_INVALID", [
      `agent ${agentTokenId} has no badge token_address`,
    ]);
  }

  let badge: IdentityBadgeResult;
  try {
    badge = await provider.checkBadge(agent.token_address);
  } catch (error) {
    return finish(false, "BADGE_INVALID", [errorReason("check_badge", error)]);
  }
  snapshot.tokenAddress = badge.token_address ?? snapshot.tokenAddress;
  snapshot.badgeValid = badge.badge_valid ?? null;
  snapshot.extensionConformant =
    badge.extension_conformant ?? badge.checks?.extension_conformant ?? null;
  snapshot.verificationPresent =
    badge.verification_present ?? badge.checks?.verification_present ?? null;
  snapshot.badgeIssues = Array.isArray(badge.issues)
    ? badge.issues.map((issue) => (typeof issue === "string" ? issue : JSON.stringify(issue)))
    : [];

  const badgeReasons: string[] = [];
  if (badge.badge_valid !== true) {
    badgeReasons.push(`check_badge badge_valid=${String(badge.badge_valid)}`);
  }
  if (snapshot.extensionConformant !== true) {
    badgeReasons.push(
      `check_badge extension_conformant=${String(snapshot.extensionConformant)}`,
    );
  }
  if (snapshot.verificationPresent !== true) {
    badgeReasons.push(
      `check_badge verification_present=${String(snapshot.verificationPresent)}`,
    );
  }
  if (snapshot.badgeIssues.length !== 0) {
    badgeReasons.push(
      `check_badge issues is not empty (${snapshot.badgeIssues.length}): ${snapshot.badgeIssues.join(
        "; ",
      )}`,
    );
  }
  if (badgeReasons.length !== 0) {
    return finish(false, "BADGE_INVALID", badgeReasons);
  }
  snapshot.checks.badge = true;

  // --- 4. CIS-8 external-key binding -------------------------------------
  const externalKey: IdentityExternalKey = {
    namespace: input.namespace,
    key_type: IDENTITY_SIGNING_KEY_TYPE,
    public_key_hex: signingPublicKeyHex,
  };
  const externalReference: IdentityExternalReference = {
    contract_address: {
      index: CIS8_CONTRACT.index,
      subindex: CIS8_CONTRACT.subindex,
    },
    kind: "Cis8",
    key: externalKey,
  };

  let keyRegistration: IdentityKeyRegistration | null;
  try {
    keyRegistration = await provider.ownerOfKey(externalKey);
  } catch (error) {
    return finish(false, "KEY_NOT_BOUND", [errorReason("owner_of_key", error)]);
  }

  let byReference: IdentityAgentRecord | null;
  try {
    byReference = await provider.agentByExternalReference(externalReference);
  } catch (error) {
    return finish(false, "KEY_NOT_BOUND", [
      errorReason("agent_by_external_reference", error),
    ]);
  }

  snapshot.keyOwner = keyRegistration?.owner ?? null;
  snapshot.keyStatus = keyRegistration?.status ?? null;
  snapshot.externalReferenceTokenId = recordTokenId(byReference);

  const bindingReasons: string[] = [];
  if (keyRegistration === null) {
    bindingReasons.push(
      `owner_of_key(${input.namespace}, ${IDENTITY_SIGNING_KEY_TYPE}, ${signingPublicKeyHex.slice(
        0,
        10,
      )}...) returned null`,
    );
  } else {
    if (keyRegistration.status !== "Active") {
      bindingReasons.push(
        `owner_of_key status=${String(keyRegistration.status)} != Active`,
      );
    }
    if (snapshot.agentOwnerAccount === null) {
      bindingReasons.push(`agent ${agentTokenId} has no Concordium owner_account`);
    } else if (!sameString(keyRegistration.owner, snapshot.agentOwnerAccount)) {
      bindingReasons.push(
        `owner_of_key owner=${String(keyRegistration.owner)} != agent owner ${snapshot.agentOwnerAccount}`,
      );
    }
  }
  if (byReference === null) {
    bindingReasons.push("agent_by_external_reference returned null");
  } else if (snapshot.externalReferenceTokenId !== agentTokenId) {
    bindingReasons.push(
      `agent_by_external_reference resolved token ${String(
        snapshot.externalReferenceTokenId,
      )} != ${agentTokenId}`,
    );
  }
  if (bindingReasons.length !== 0) {
    return finish(false, "KEY_NOT_BOUND", bindingReasons);
  }
  snapshot.checks.binding = true;

  return finish(true, "IDENTITY_VERIFIED", []);
}

/** Live read-only provider backed by the Concordium Agent Registry MCP. */
export function createMcpIdentityProvider(
  client: ConcordiumMcpClient,
  network: string = CONCORDIUM_NETWORK,
): IdentityReadProvider {
  return {
    async isActive(tokenId) {
      return client.callReadTool<IdentityActiveResult>("is_active", {
        network,
        token_id: tokenId,
      });
    },
    async verifyAgentCard(tokenId) {
      return client.callReadTool<IdentityCardResult>("verify_agent_card", {
        network,
        token_id: tokenId,
        fetch: true,
      });
    },
    async getAgent(tokenId) {
      return client.callReadTool<IdentityAgentRecord | null>("agent_of", {
        network,
        token_id: tokenId,
      });
    },
    async checkBadge(tokenAddress) {
      return client.callReadTool<IdentityBadgeResult>("check_badge", {
        network,
        id: tokenAddress,
      });
    },
    async ownerOfKey(key) {
      return client.callReadTool<IdentityKeyRegistration | null>("owner_of_key", {
        network,
        external_key: key,
      });
    },
    async agentByExternalReference(reference) {
      return client.callReadTool<IdentityAgentRecord | null>(
        "agent_by_external_reference",
        { network, external_reference: reference },
      );
    },
  };
}
