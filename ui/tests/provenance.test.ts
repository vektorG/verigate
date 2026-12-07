import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { captured } from "../src/lib/captured";
import { ccdProvenance } from "../src/data/ccd-provenance";

/**
 * N3/N4 provenance: every captured value must trace back to a committed
 * evidence file, and no component may embed chain data by hand.
 */

const SOURCES = {
  "data/ens-evidence.json": JSON.parse(readFileSync("data/ens-evidence.json", "utf8")),
  "data/uniswap-evidence.json": JSON.parse(
    readFileSync("data/uniswap-evidence.json", "utf8"),
  ),
} as const;

type SourceKey = keyof typeof SOURCES;

function sourceText(path: SourceKey): string {
  return JSON.stringify(SOURCES[path]);
}

function walk(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
    return;
  }
  if (value !== null && typeof value === "object") {
    const node = value as Record<string, unknown>;
    visit(node);
    for (const child of Object.values(node)) walk(child, visit);
  }
}

function isSourceKey(path: string): path is SourceKey {
  return path === "data/ens-evidence.json" || path === "data/uniswap-evidence.json";
}

function hexValues(text: string, bytes: number): string[] {
  return (
    text.match(
      new RegExp(`(?<![0-9a-fA-F])0x[0-9a-fA-F]{${bytes * 2}}(?![0-9a-fA-F])`, "g"),
    ) ?? []
  );
}

describe("captured provenance (N3, N4)", () => {
  it("attributes every provenance record to a committed source", () => {
    let checked = 0;
    walk(captured, (node) => {
      if (typeof node.sourceFile !== "string" || typeof node.capturedAt !== "string") {
        return;
      }
      checked += 1;
      expect(isSourceKey(node.sourceFile)).toBe(true);
      if (!isSourceKey(node.sourceFile)) return;
      const text = sourceText(node.sourceFile);
      expect(text).toContain(node.capturedAt);
      if (typeof node.txHash === "string") {
        expect(text.toLowerCase()).toContain(node.txHash.toLowerCase());
      }
    });
    expect(checked).toBeGreaterThan(20);
  });

  it("finds every swap, permit and phase transaction in the evidence files", () => {
    const hashes = new Set(hexValues(JSON.stringify(captured), 32).map((h) => h.toLowerCase()));
    const evidence = new Set(
      hexValues(
        `${sourceText("data/ens-evidence.json")}${sourceText("data/uniswap-evidence.json")}`,
        32,
      ).map((h) => h.toLowerCase()),
    );
    expect(hashes.size).toBeGreaterThan(20);
    for (const hash of hashes) {
      expect(evidence.has(hash), `hash ${hash} missing from evidence`).toBe(true);
    }
  });

  it("keeps pool and ENS addresses attributable to their source", () => {
    const ensText = sourceText("data/ens-evidence.json").toLowerCase();
    const uniText = sourceText("data/uniswap-evidence.json").toLowerCase();
    for (const pool of captured.pools) {
      expect(uniText).toContain(pool.address.toLowerCase());
    }
    for (const name of captured.ens.names) {
      expect(ensText).toContain(name.address.toLowerCase());
      expect(ensText).toContain(name.resolver.toLowerCase());
      expect(ensText).toContain(name.namehash.toLowerCase());
      expect(ensText).toContain(name.labelhash.toLowerCase());
    }
    expect(uniText).toContain(captured.hardened.txHash!.toLowerCase());
  });

  it("copies the exact one-field floor diff from the PATCH #2b evidence", () => {
    const evidence = SOURCES["data/uniswap-evidence.json"] as {
      patch2b: {
        hardening: {
          rawCalldata: string;
          hardenedCalldata: string;
          changedFields: { before: string; after: string; field: string }[];
        };
      };
    };
    const patch = evidence.patch2b.hardening;
    expect(captured.raw.calldata).toBe(patch.rawCalldata);
    expect(captured.hardened.calldata).toBe(patch.hardenedCalldata);
    expect(captured.raw.decoded.minHopPriceX36).toEqual([]);
    expect(captured.hardened.decoded.minHopPriceX36).toEqual([
      "21094405407212000000000000000000000000000000",
    ]);
    expect(patch.changedFields[0]?.before).toBe("[]");
    expect(captured.hardened.diff?.before).toBe("[]");
    expect(captured.hardened.diff?.after).toBe(patch.changedFields[0]?.after);
  });

  it("does not hardcode chain data in UI components", () => {
    const dir = "ui/src/components";
    const files = readdirSync(dir)
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => join(dir, file));
    files.push("ui/src/App.tsx");
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      expect(statSync(file).isFile()).toBe(true);
      const text = readFileSync(file, "utf8");
      const hardcoded = [...hexValues(text, 20), ...hexValues(text, 32)];
      expect(hardcoded, `${file} embeds chain data`).toEqual([]);
    }
  });
});

const CCD = JSON.parse(readFileSync("data/ccd-evidence.json", "utf8")) as {
  network: string;
  caip_prefix: string;
  contracts: { cis8004: string; cis8: string };
  agent: { token_id: string; token_address: string; owner_account: string };
  card_v2: { sha256: string; path: string };
  set_agent_uri: { agent_uri: string };
  verification: {
    status: string;
    badge_valid: boolean;
    extension_conformant: boolean;
    verification_present: boolean;
    issues: string[];
    cis8_owner: string;
    cis8_status: string;
    external_reference_token_id: string;
  };
  identity_gate: {
    agent_a: { signing_evm_address: string; signing_calls: number; verdict: Json };
    agent_b: { signing_evm_address: string; signing_calls: number; verdict: Json };
  };
  canary_agent: {
    token_id: string;
    token_address: string;
    status_after: string;
    register: { transaction_hash: string; ccdscan_url: string };
    revoke: { transaction_hash: string; ccdscan_url: string };
    signing_calls: number;
    verdict: { code: string };
  };
  audit_anchor: {
    merkle_root: string;
    transaction_hash: string;
    ccdscan_url: string;
    metadata_key: string;
    contract: string;
    readback_match: boolean;
  };
};

const AUDIT = JSON.parse(readFileSync("data/audit-article12.json", "utf8")) as {
  generatedAt: string;
  entryCount: number;
  merkleRoot: string;
  anchor: { txHash: string; ccdscanUrl: string; metadataKey: string; contract: string };
  entries: { entryHash: string; identityVerdictCode: string; signingCalls: number }[];
};

type Json = Record<string, unknown>;

function verdictOf(input: Json): Json {
  return input.verdict as Json;
}

describe("Concordium provenance", () => {
  it("matches the network, primary agent and card in ccd-evidence.json", () => {
    expect(ccdProvenance.network.name).toBe(CCD.network);
    expect(ccdProvenance.network.caipPrefix).toBe(CCD.caip_prefix);
    expect(ccdProvenance.network.cis8004).toBe(CCD.contracts.cis8004);
    expect(ccdProvenance.network.cis8).toBe(CCD.contracts.cis8);

    expect(ccdProvenance.primaryAgent.tokenId).toBe(CCD.agent.token_id);
    expect(ccdProvenance.primaryAgent.tokenAddress).toBe(CCD.agent.token_address);
    expect(ccdProvenance.primaryAgent.ownerAccount).toBe(CCD.agent.owner_account);
    expect(ccdProvenance.primaryAgent.status).toBe(CCD.verification.status);
    expect(ccdProvenance.primaryAgent.card.sha256).toBe(CCD.card_v2.sha256);
    expect(ccdProvenance.primaryAgent.card.path).toBe(CCD.card_v2.path);
    expect(ccdProvenance.primaryAgent.card.url).toBe(CCD.set_agent_uri.agent_uri);

    expect(ccdProvenance.primaryAgent.badge.badgeValid).toBe(CCD.verification.badge_valid);
    expect(ccdProvenance.primaryAgent.badge.extensionConformant).toBe(
      CCD.verification.extension_conformant,
    );
    expect(ccdProvenance.primaryAgent.badge.verificationPresent).toBe(
      CCD.verification.verification_present,
    );
    expect(ccdProvenance.primaryAgent.badge.issues).toEqual(CCD.verification.issues);

    expect(ccdProvenance.primaryAgent.binding.signingEvmAddress).toBe(
      CCD.identity_gate.agent_a.signing_evm_address,
    );
    expect(ccdProvenance.primaryAgent.binding.ownerAccount).toBe(
      CCD.verification.cis8_owner,
    );
    expect(ccdProvenance.primaryAgent.binding.status).toBe(CCD.verification.cis8_status);
    expect(ccdProvenance.primaryAgent.binding.externalReferenceTokenId).toBe(
      CCD.verification.external_reference_token_id,
    );
  });

  it("copies all seven live Concordium transactions with CCDScan links", () => {
    expect(ccdProvenance.transactions).toHaveLength(7);
    for (const tx of ccdProvenance.transactions) {
      expect(tx.ccdscanUrl.startsWith("https://testnet.ccdscan.io/")).toBe(true);
      expect(JSON.stringify(CCD)).toContain(tx.hash);
      expect(tx.ccdscanUrl).toContain(tx.hash);
    }
    const hashes = ccdProvenance.transactions.map((tx) => tx.hash);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(hashes).toContain(CCD.canary_agent.revoke.transaction_hash);
    expect(hashes).toContain(CCD.audit_anchor.transaction_hash);
  });

  it("reproduces the three live-backed identity scenarios", () => {
    const byId = new Map(ccdProvenance.scenarios.map((scenario) => [scenario.id, scenario]));

    const authorized = byId.get("authorized");
    expect(authorized?.code).toBe(verdictOf(CCD.identity_gate.agent_a).code);
    expect(authorized?.signingCalls).toBe(CCD.identity_gate.agent_a.signing_calls);
    expect(authorized?.checks).toEqual({ active: true, card: true, badge: true, binding: true });

    const unbound = byId.get("unbound");
    expect(unbound?.code).toBe(verdictOf(CCD.identity_gate.agent_b).code);
    expect(unbound?.signingCalls).toBe(CCD.identity_gate.agent_b.signing_calls);
    expect(unbound?.checks).toEqual({ active: true, card: true, badge: true, binding: false });

    const revoked = byId.get("revoked");
    expect(revoked?.code).toBe(CCD.canary_agent.verdict.code);
    expect(revoked?.code).toBe("IDENTITY_REVOKED");
    expect(revoked?.tokenId).toBe(CCD.canary_agent.token_id);
    expect(revoked?.signingCalls).toBe(CCD.canary_agent.signing_calls);
    expect(revoked?.checks.active).toBe(false);
    expect(revoked?.revokeTx?.hash).toBe(CCD.canary_agent.revoke.transaction_hash);
    for (const scenario of ccdProvenance.scenarios) {
      expect(scenario.signingCalls).toBe(0);
    }
  });

  it("matches the Article 12 audit journal, Merkle root and anchor", () => {
    expect(ccdProvenance.audit.merkleRoot).toBe(AUDIT.merkleRoot);
    expect(ccdProvenance.audit.merkleRoot).toBe(CCD.audit_anchor.merkle_root);
    expect(ccdProvenance.audit.entryCount).toBe(AUDIT.entryCount);
    expect(ccdProvenance.audit.anchor.contract).toBe(AUDIT.anchor.contract);
    expect(ccdProvenance.audit.anchor.metadataKey).toBe(CCD.audit_anchor.metadata_key);
    expect(ccdProvenance.audit.anchor.txHash).toBe(AUDIT.anchor.txHash);
    expect(ccdProvenance.audit.anchor.txHash).toBe(CCD.audit_anchor.transaction_hash);
    expect(ccdProvenance.audit.anchor.ccdscanUrl).toBe(AUDIT.anchor.ccdscanUrl);
    expect(ccdProvenance.audit.anchor.readbackStatus).toBe(
      CCD.audit_anchor.readback_match ? "MATCH" : "MISMATCH",
    );

    expect(ccdProvenance.audit.entries).toHaveLength(AUDIT.entries.length);
    ccdProvenance.audit.entries.forEach((entry, index) => {
      const source = AUDIT.entries[index];
      expect(entry.entryHash).toBe(source?.entryHash);
      expect(entry.identityVerdictCode).toBe(source?.identityVerdictCode);
      expect(entry.signingCalls).toBe(source?.signingCalls);
    });
  });

  it("exports the exact committed Article 12 JSON and CSV strings", () => {
    expect(ccdProvenance.audit.rawJson).toBe(
      readFileSync("data/audit-article12.json", "utf8"),
    );
    expect(ccdProvenance.audit.rawCsv).toBe(
      readFileSync("data/audit-article12.csv", "utf8"),
    );
  });

  it("keeps every Concordium value attributable to a committed evidence file", () => {
    const evidence = JSON.stringify(CCD);
    for (const tx of ccdProvenance.transactions) {
      expect(evidence).toContain(tx.hash);
    }
    for (const entry of ccdProvenance.audit.entries) {
      expect(JSON.stringify(AUDIT)).toContain(entry.entryHash);
    }
    expect(JSON.stringify(AUDIT)).toContain(ccdProvenance.audit.merkleRoot);
  });
});
