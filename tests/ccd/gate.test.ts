import { describe, expect, it, vi } from "vitest";
import type { Hex } from "viem";

import {
  IDENTITY_NAMESPACE,
  verifyIdentityGate,
  type IdentityBadgeResult,
  type IdentityGateInput,
  type IdentityReadProvider,
} from "../../src/ccd/gate.js";
import { signMandate } from "../../src/core/mandate.js";
import {
  verifyUniswapSwap,
  type VerifyUniswapRequest,
} from "../../src/uniswap/verify.js";
import { verifyVeriGatePipeline } from "../../src/verigate/pipeline.js";
import {
  NOW,
  RECIPIENT,
  agentAccount,
  buildTestIntent,
  buildTestMandate,
  buildTestQuote,
  buildV3SwapCalldata,
  ownerAccount,
} from "../helpers/fixtures.js";

const TEST_ACCOUNT = "3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E";
const OTHER_ACCOUNT = "4zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E";
const TOKEN_ADDRESS = "JyP9UgQ9qgJz4j5ahR1gb";
const PUBLIC_KEY = `04${"ab".repeat(64)}`;
const TOKEN_ID = "1834";

function identityInput(overrides: Partial<IdentityGateInput> = {}): IdentityGateInput {
  return {
    signingEvmAddress: agentAccount.address,
    signingPublicKeyHex: PUBLIC_KEY,
    agentTokenId: TOKEN_ID,
    namespace: IDENTITY_NAMESPACE,
    ...overrides,
  };
}

const validBadge: IdentityBadgeResult = {
  token_address: TOKEN_ADDRESS,
  badge_valid: true,
  extension_conformant: true,
  verification_present: true,
  issues: [],
  checks: {
    extension_conformant: true,
    verification_present: true,
  },
};

function provider(overrides: Partial<IdentityReadProvider> = {}): IdentityReadProvider {
  const base: IdentityReadProvider = {
    isActive: async () => ({ active: true, status: "Active", exists: true }),
    verifyAgentCard: async () => ({
      match: true,
      on_chain_hash_hex: "aa".repeat(32),
      fetched: { sha256_hex: "aa".repeat(32) },
    }),
    getAgent: async () => ({
      token_id: TOKEN_ID,
      token_address: TOKEN_ADDRESS,
      owner_account: TEST_ACCOUNT,
      status: "Active",
    }),
    checkBadge: async () => validBadge,
    ownerOfKey: async () => ({
      owner: TEST_ACCOUNT,
      status: "Active",
      proof_scheme: "ethereum-personal-sign",
    }),
    agentByExternalReference: async () => ({
      token_id: TOKEN_ID,
      token_id_u64: Number(TOKEN_ID),
      token_address: TOKEN_ADDRESS,
      owner_account: TEST_ACCOUNT,
      status: "Active",
    }),
  };
  return { ...base, ...overrides };
}

async function swapRequest(): Promise<VerifyUniswapRequest> {
  const mandate = buildTestMandate();
  const intent = buildTestIntent();
  const quote = buildTestQuote();
  return {
    mandate,
    signature: await signMandate(ownerAccount, mandate),
    intent,
    agent: agentAccount.address,
    apiQuote: quote,
    onchainQuote: quote,
    swap: {
      to: intent.router,
      data: buildV3SwapCalldata({ recipient: RECIPIENT }),
      value: 0n,
      chainId: 11155111,
    },
    now: NOW,
  };
}

function signingSpy() {
  return vi.fn(async () => `0x${"11".repeat(65)}` as Hex);
}

async function runPipeline(
  identityProvider: IdentityReadProvider,
  signTransaction = signingSpy(),
) {
  return verifyVeriGatePipeline(
    { identity: identityInput(), swap: await swapRequest() },
    { identityProvider, signTransaction },
  );
}

function expectBlocked(
  result: Awaited<ReturnType<typeof verifyVeriGatePipeline>>,
  code: string,
): void {
  expect(result.ok).toBe(false);
  expect(result.code).toBe(code);
  expect(result.signingCalls).toBe(0);
  if (!result.ok) expect(result.identity.allowed).toBe(false);
}

describe("Concordium identity gate", () => {
  it("allows a fully bound Active agent and proceeds to swap verification", async () => {
    const sign = signingSpy();
    const result = await runPipeline(provider(), sign);

    expect(result.ok).toBe(true);
    expect(result.code).toBe("IDENTITY_VERIFIED");
    expect(result.identity.allowed).toBe(true);
    expect(result.identity.reasons).toEqual([]);
    expect(result.identity.snapshot.checks).toEqual({
      active: true,
      card: true,
      badge: true,
      binding: true,
    });
    if (result.ok) {
      expect(result.swap.ok).toBe(true);
      expect(result.signingCalls).toBe(1);
    }
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it("blocks a revoked agent with IDENTITY_REVOKED and 0 signing calls", async () => {
    const result = await runPipeline(
      provider({
        isActive: async () => ({ active: false, status: "Revoked", exists: true }),
      }),
    );

    expectBlocked(result, "IDENTITY_REVOKED");
    if (!result.ok) {
      expect(result.identity.reasons.join(" ")).toMatch(/is_active\(1834\)/);
      expect(result.swap).toBeUndefined();
    }
  });

  it("checks is_active first and does not continue after a revoked agent", async () => {
    const card = vi.fn(async () => ({ match: true }));
    const badge = vi.fn(async () => validBadge);
    const key = vi.fn(async () => ({ owner: TEST_ACCOUNT, status: "Active" }));

    const result = await verifyIdentityGate(
      identityInput(),
      provider({
        isActive: async () => ({ active: false, status: "Revoked" }),
        verifyAgentCard: card,
        checkBadge: badge,
        ownerOfKey: key,
      }),
    );

    expect(result.code).toBe("IDENTITY_REVOKED");
    expect(card).not.toHaveBeenCalled();
    expect(badge).not.toHaveBeenCalled();
    expect(key).not.toHaveBeenCalled();
  });

  it("blocks a card hash mismatch with CARD_HASH_MISMATCH and 0 signing calls", async () => {
    const result = await runPipeline(
      provider({
        verifyAgentCard: async () => ({
          match: false,
          on_chain_hash_hex: "aa".repeat(32),
          fetched: { sha256_hex: "bb".repeat(32) },
        }),
      }),
    );

    expectBlocked(result, "CARD_HASH_MISMATCH");
    if (!result.ok) {
      expect(result.identity.snapshot.cardMatch).toBe(false);
      expect(result.identity.reasons.join(" ")).toMatch(/on-chain=.*fetched=/);
    }
  });

  it("blocks a badge that is not valid with BADGE_INVALID and 0 signing calls", async () => {
    const result = await runPipeline(
      provider({
        checkBadge: async () => ({
          ...validBadge,
          badge_valid: false,
        }),
      }),
    );

    expectBlocked(result, "BADGE_INVALID");
    if (!result.ok) {
      expect(result.identity.snapshot.badgeValid).toBe(false);
      expect(result.identity.reasons.join(" ")).toMatch(/badge_valid=false/);
    }
  });

  it("blocks a badge with non-empty issues with BADGE_INVALID and 0 signing calls", async () => {
    const result = await runPipeline(
      provider({
        checkBadge: async () => ({
          ...validBadge,
          issues: ["owner does not match on-chain record"],
        }),
      }),
    );

    expectBlocked(result, "BADGE_INVALID");
    if (!result.ok) {
      expect(result.identity.snapshot.badgeIssues).toEqual([
        "owner does not match on-chain record",
      ]);
      expect(result.identity.reasons.join(" ")).toMatch(/issues is not empty/);
    }
  });

  it("blocks an EVM key that is not registered in CIS-8 with KEY_NOT_BOUND", async () => {
    const result = await runPipeline(
      provider({
        ownerOfKey: async () => null,
      }),
    );

    expectBlocked(result, "KEY_NOT_BOUND");
    if (!result.ok) {
      expect(result.identity.snapshot.keyOwner).toBeNull();
      expect(result.identity.reasons.join(" ")).toMatch(/owner_of_key\(.*returned null/);
    }
  });

  it("blocks a CIS-8 key owned by a different account with KEY_NOT_BOUND", async () => {
    const result = await runPipeline(
      provider({
        ownerOfKey: async () => ({
          owner: OTHER_ACCOUNT,
          status: "Active",
          proof_scheme: "ethereum-personal-sign",
        }),
      }),
    );

    expectBlocked(result, "KEY_NOT_BOUND");
    if (!result.ok) {
      expect(result.identity.reasons.join(" ")).toMatch(/!= agent owner/);
    }
  });

  it("blocks a non-Active CIS-8 key with KEY_NOT_BOUND", async () => {
    const result = await runPipeline(
      provider({
        ownerOfKey: async () => ({
          owner: TEST_ACCOUNT,
          status: "Revoked",
          proof_scheme: "ethereum-personal-sign",
        }),
      }),
    );

    expectBlocked(result, "KEY_NOT_BOUND");
    if (!result.ok) {
      expect(result.identity.reasons.join(" ")).toMatch(/status=Revoked != Active/);
    }
  });

  it("blocks a mismatched agent_by_external_reference with KEY_NOT_BOUND", async () => {
    const result = await runPipeline(
      provider({
        agentByExternalReference: async () => ({
          token_id: "9999",
          token_id_u64: 9999,
          token_address: "DifferentTokenAddress",
          owner_account: TEST_ACCOUNT,
          status: "Active",
        }),
      }),
    );

    expectBlocked(result, "KEY_NOT_BOUND");
    if (!result.ok) {
      expect(result.identity.snapshot.externalReferenceTokenId).toBe("9999");
      expect(result.identity.reasons.join(" ")).toMatch(/resolved token 9999 != 1834/);
    }
  });

  it("never calls the signing callback when the legacy verifier is opted in and identity fails", async () => {
    const sign = signingSpy();
    const request = await swapRequest();
    const result = await verifyVeriGatePipeline(
      { identity: identityInput(), swap: request },
      {
        identityProvider: provider({
          isActive: async () => ({ active: false, status: "Revoked" }),
        }),
        signTransaction: sign,
      },
    );

    expect(result.ok).toBe(false);
    expect(result.code).toBe("IDENTITY_REVOKED");
    expect(result.signingCalls).toBe(0);
    expect(sign).not.toHaveBeenCalled();
  });

  it("is opt-in on the legacy verifier and can be enabled as a parameter", async () => {
    const request = await swapRequest();
    const isActive = vi.fn(async () => ({ active: false, status: "Revoked" }));
    const identityProvider = provider({ isActive });

    const disabled = await verifyUniswapSwap(request, {
      identityGate: { input: identityInput(), provider: identityProvider, enabled: false },
    });
    expect(disabled.ok).toBe(true);
    expect(isActive).not.toHaveBeenCalled();

    const enabled = await verifyUniswapSwap(request, {
      identityGate: { input: identityInput(), provider: identityProvider },
    });
    expect(enabled.ok).toBe(false);
    if (!enabled.ok) expect(enabled.code).toBe("IDENTITY_REVOKED");
    expect(isActive).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed binding inputs without allowing the gate", async () => {
    const result = await verifyIdentityGate(
      identityInput({ namespace: "eip155:1" as typeof IDENTITY_NAMESPACE }),
      provider(),
    );

    expect(result.allowed).toBe(false);
    expect(result.code).toBe("KEY_NOT_BOUND");
    expect(result.reasons.join(" ")).toMatch(/unsupported identity namespace/);
  });
});
