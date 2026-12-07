import { describe, expect, it } from "vitest";

import {
  ARTICLE12_REGULATION,
  canonicalAuditJson,
  computeAuditMerkleRoot,
  computeEntryHash,
  createAuditEntry,
  exportArticle12Csv,
  exportArticle12Json,
  generateMerkleProof,
  verifyEntryHash,
  verifyMerkleProof,
  type AuditEntry,
  type AuditEntryInput,
} from "../../src/ccd/audit.js";
import {
  checkCounterpartyAccount,
  type CounterpartyBadgeProvider,
} from "../../src/ccd/counterparty.js";

const ACCOUNT = "3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E";
const TOKEN_ADDRESS = "JyP9UgQ9qgJz4j5ahR1gb";

function entryInput(overrides: Partial<AuditEntryInput> = {}): AuditEntryInput {
  const base: AuditEntryInput = {
    id: "verigate-1834-agent-a-identity-verified",
    timestamp: "2026-12-07T16:02:03.173Z",
    regulation: ARTICLE12_REGULATION,
    agentTokenId: "1834",
    tokenAddress: TOKEN_ADDRESS,
    concordiumOwner: ACCOUNT,
    namespace: "eip155:11155111",
    signingEvmAddress: "0x55e6b3638fF4191dC5824120103Ebe90aA2388f6",
    mandateHash: "ab".repeat(32),
    identityVerdictCode: "IDENTITY_VERIFIED",
    identityAllowed: true,
    swapVerdict: null,
    signingCalls: 0,
    txHash: null,
  };
  return { ...base, ...overrides };
}

function threeEntries(): AuditEntry[] {
  return [
    createAuditEntry(entryInput()),
    createAuditEntry(
      entryInput({
        id: "verigate-1834-agent-b-key-not-bound",
        identityVerdictCode: "KEY_NOT_BOUND",
        identityAllowed: false,
        signingEvmAddress: "0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f",
        mandateHash: "cd".repeat(32),
      }),
    ),
    createAuditEntry(
      entryInput({
        id: "verigate-1835-canary-identity-revoked",
        agentTokenId: "1835",
        identityVerdictCode: "IDENTITY_REVOKED",
        identityAllowed: false,
        txHash: "ef".repeat(32),
      }),
    ),
  ];
}

describe("EU AI Act Article 12 audit entry hashing", () => {
  it("hashes the canonical key-sorted entry deterministically", () => {
    const a = entryInput();
    const b: AuditEntryInput = {
      txHash: a.txHash,
      signingCalls: a.signingCalls,
      swapVerdict: a.swapVerdict,
      identityAllowed: a.identityAllowed,
      identityVerdictCode: a.identityVerdictCode,
      mandateHash: a.mandateHash,
      signingEvmAddress: a.signingEvmAddress,
      namespace: a.namespace,
      concordiumOwner: a.concordiumOwner,
      tokenAddress: a.tokenAddress,
      agentTokenId: a.agentTokenId,
      regulation: a.regulation,
      timestamp: a.timestamp,
      id: a.id,
    };

    expect(canonicalAuditJson(a)).toBe(canonicalAuditJson(b));
    expect(computeEntryHash(a)).toBe(computeEntryHash(b));
    expect(computeEntryHash(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("detects tampering with any single field", () => {
    const entry = createAuditEntry(entryInput());
    expect(verifyEntryHash(entry)).toBe(true);

    const tampered: AuditEntry = {
      ...entry,
      identityVerdictCode: "IDENTITY_REVOKED",
    };
    expect(verifyEntryHash(tampered)).toBe(false);
    expect(computeEntryHash(tampered)).not.toBe(entry.entryHash);
  });

  it("excludes entryHash itself from the hash input", () => {
    const entry = createAuditEntry(entryInput());
    const alteredHashOnly: AuditEntry = { ...entry, entryHash: "00".repeat(32) };
    expect(computeEntryHash(alteredHashOnly)).toBe(entry.entryHash);
    expect(verifyEntryHash(alteredHashOnly)).toBe(false);
  });
});

describe("deterministic SHA-256 Merkle tree", () => {
  it("computes the same root for the same leaves", () => {
    const entries = threeEntries();
    expect(computeAuditMerkleRoot(entries)).toBe(computeAuditMerkleRoot(entries));
    expect(computeAuditMerkleRoot(entries)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes the root when one field is mutated", () => {
    const entries = threeEntries();
    const originalRoot = computeAuditMerkleRoot(entries);
    const tampered = entries.map((entry, index) => {
      if (index !== 1) return entry;
      const changed: AuditEntryInput = {
        id: entry.id,
        timestamp: entry.timestamp,
        regulation: entry.regulation,
        agentTokenId: entry.agentTokenId,
        tokenAddress: entry.tokenAddress,
        concordiumOwner: entry.concordiumOwner,
        namespace: entry.namespace,
        signingEvmAddress: entry.signingEvmAddress,
        mandateHash: entry.mandateHash,
        identityVerdictCode: "IDENTITY_VERIFIED",
        identityAllowed: entry.identityAllowed,
        swapVerdict: entry.swapVerdict,
        signingCalls: entry.signingCalls,
        txHash: entry.txHash,
      };
      return createAuditEntry(changed);
    });
    expect(computeAuditMerkleRoot(tampered)).not.toBe(originalRoot);
  });

  it("verifies every generated proof and rejects a tampered leaf", () => {
    const entries = threeEntries();
    const root = computeAuditMerkleRoot(entries);

    entries.forEach((entry, index) => {
      const proof = generateMerkleProof(entries, index);
      expect(proof.root).toBe(root);
      expect(verifyMerkleProof(entry.entryHash, proof, root)).toBe(true);
      expect(verifyMerkleProof("00".repeat(32), proof, root)).toBe(false);
    });
  });

  it("rejects a tampered sibling path", () => {
    const entries = threeEntries();
    const root = computeAuditMerkleRoot(entries);
    const proof = generateMerkleProof(entries, 0);
    const first = proof.siblings[0];
    expect(first).toBeDefined();
    if (!first) return;

    const tampered = {
      ...proof,
      siblings: [{ ...first, hash: "11".repeat(32) }, ...proof.siblings.slice(1)],
    };
    expect(verifyMerkleProof(entries[0]?.entryHash ?? "", tampered, root)).toBe(false);
  });

  it("rejects an empty journal", () => {
    expect(() => computeAuditMerkleRoot([])).toThrow(/no leaves/);
  });
});

describe("Article 12 exporters", () => {
  it("exports structured JSON with the anchor metadata", () => {
    const entries = threeEntries();
    const exported = exportArticle12Json(entries, {
      contract: "12802,0",
      tokenId: "1834",
      metadataKey: "verigate.audit.merkle_root",
      txHash: "22".repeat(32),
      ccdscanUrl: `https://testnet.ccdscan.io/?dhash=${"22".repeat(32)}`,
    });

    expect(exported.regulation).toBe(ARTICLE12_REGULATION);
    expect(exported.entryCount).toBe(3);
    expect(exported.merkleRoot).toBe(computeAuditMerkleRoot(entries));
    expect(exported.anchor).toEqual({
      contract: "12802,0",
      tokenId: "1834",
      metadataKey: "verigate.audit.merkle_root",
      txHash: "22".repeat(32),
      ccdscanUrl: `https://testnet.ccdscan.io/?dhash=${"22".repeat(32)}`,
    });
    expect(exported.entries).toHaveLength(3);
    expect(exported.entries[0]?.entryHash).toBe(entries[0]?.entryHash);
    expect(new Date(exported.generatedAt).toString()).not.toBe("Invalid Date");
  });

  it("exports RFC-4180 CSV with CRLF and escaping", () => {
    const tricky = createAuditEntry(
      entryInput({ id: 'entry,with"comma\nand newline' }),
    );
    const csv = exportArticle12Csv([tricky]);
    const lines = csv.split("\r\n");

    expect(lines[0]).toBe(
      "id,timestamp,regulation,agentTokenId,tokenAddress,concordiumOwner,namespace,signingEvmAddress,mandateHash,identityVerdictCode,identityAllowed,swapVerdict,signingCalls,txHash,entryHash",
    );
    expect(csv).toContain('"entry,with""comma\nand newline"');
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(lines).toHaveLength(3);
  });
});

const ACCOUNT_LONG = "3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E";

function provider(overrides: Partial<CounterpartyBadgeProvider> = {}): CounterpartyBadgeProvider {
  const base: CounterpartyBadgeProvider = {
    checkAccountBadges: async () => ({
      account: ACCOUNT_LONG,
      agent_count: 1,
      summary: { valid: 1, invalid: 0 },
      agents: [
        {
          token_id: 1834,
          token_address: TOKEN_ADDRESS,
          badge_valid: true,
          issues: [],
          checks: { extension_conformant: true, verification_present: true },
        },
      ],
    }),
    checkBadge: async () => ({
      token_id: 1834,
      token_address: TOKEN_ADDRESS,
      badge_valid: true,
      issues: [],
      checks: { extension_conformant: true, verification_present: true },
    }),
  };
  return { ...base, ...overrides };
}

describe("counterparty badge checks", () => {
  it("accepts an account whose agents all carry a valid badge", async () => {
    const result = await checkCounterpartyAccount(ACCOUNT_LONG, provider());
    expect(result.kind).toBe("account");
    expect(result.valid).toBe(true);
    expect(result.badgeCount).toBe(1);
    expect(result.reasons).toEqual([]);
  });

  it("rejects an account with no badge-bearing agents", async () => {
    const result = await checkCounterpartyAccount(
      ACCOUNT_LONG,
      provider({
        checkAccountBadges: async () => ({
          account: ACCOUNT_LONG,
          agent_count: 0,
          summary: { valid: 0, invalid: 0 },
          agents: [],
        }),
      }),
    );
    expect(result.kind).toBe("account");
    expect(result.valid).toBe(false);
    expect(result.reasons.join(" ")).toMatch(/no badge-bearing agents/);
  });

  it("rejects a missing or invalid badge token", async () => {
    const tokenProvider = provider({
      parseTokenAddress: async () => ({ token_id: "1834" }),
      checkBadge: async () => ({
        token_id: 1834,
        token_address: TOKEN_ADDRESS,
        badge_valid: false,
        issues: ["missing concordium extension"],
      }),
    });
    const result = await checkCounterpartyAccount(TOKEN_ADDRESS, tokenProvider);
    expect(result.kind).toBe("token");
    expect(result.valid).toBe(false);
    expect(result.reasons.join(" ")).toMatch(/badge_valid=false/);
  });

  it("accepts a valid badge token", async () => {
    const result = await checkCounterpartyAccount(
      TOKEN_ADDRESS,
      provider({
        parseTokenAddress: async () => ({ token_id: "1834" }),
      }),
    );
    expect(result.kind).toBe("token");
    expect(result.valid).toBe(true);
    expect(result.badgeCount).toBe(1);
  });
});
