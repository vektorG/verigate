import { describe, expect, it } from "vitest";
import { hashDomain } from "viem";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  CONSENT_TYPEHASH,
  buildConsent,
  consentDomain,
  recoverConsentSigner,
  signConsent,
  type Consent,
} from "../src/ens/consent.js";
import { namehash } from "../src/ens/dns.js";

const agent = privateKeyToAccount(
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
);
const otherAccount = "0x00000000000000000000000000000000000000bb" as Address;
const node = namehash("mfleet-alpha.eth") as Hex;

function baseConsent(): Consent {
  return {
    node,
    accountChainId: 11155111n,
    account: agent.address,
    expiresAt: 1_900_000_000n,
  };
}

describe("consent", () => {
  it("uses the exact ENSIP-28 domain", () => {
    expect(consentDomain()).toEqual({
      name: "ENS Name Owned Accounts",
      version: "1",
      chainId: 11155111,
    });
  });

  it("has the documented Consent type hash", () => {
    expect(CONSENT_TYPEHASH).toBe(
      "0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d",
    );
  });

  it("computes the documented Sepolia domain separator", () => {
    expect(
      hashDomain({
        domain: { ...consentDomain(), chainId: BigInt(consentDomain().chainId) },
        types: {
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
          ],
        },
      }),
    ).toBe(
      "0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6",
    );
  });

  it("sign -> recover returns the agent address", async () => {
    const consent = baseConsent();
    const signature = await signConsent(agent, consent);
    const recovered = await recoverConsentSigner(consent, signature);
    expect(recovered.toLowerCase()).toBe(agent.address.toLowerCase());
  });

  it("a tampered node recovers a different signer", async () => {
    const consent = baseConsent();
    const signature = await signConsent(agent, consent);
    const tampered = { ...consent, node: namehash("mfleet-beta.eth") as Hex };
    const recovered = await recoverConsentSigner(tampered, signature);
    expect(recovered.toLowerCase()).not.toBe(agent.address.toLowerCase());
  });

  it("a tampered accountChainId recovers a different signer", async () => {
    const consent = baseConsent();
    const signature = await signConsent(agent, consent);
    const tampered = { ...consent, accountChainId: 1n };
    const recovered = await recoverConsentSigner(tampered, signature);
    expect(recovered.toLowerCase()).not.toBe(agent.address.toLowerCase());
  });

  it("a tampered account recovers a different signer", async () => {
    const consent = baseConsent();
    const signature = await signConsent(agent, consent);
    const tampered = { ...consent, account: otherAccount };
    const recovered = await recoverConsentSigner(tampered, signature);
    expect(recovered.toLowerCase()).not.toBe(agent.address.toLowerCase());
  });

  it("a tampered expiresAt recovers a different signer", async () => {
    const consent = baseConsent();
    const signature = await signConsent(agent, consent);
    const tampered = { ...consent, expiresAt: consent.expiresAt + 1n };
    const recovered = await recoverConsentSigner(tampered, signature);
    expect(recovered.toLowerCase()).not.toBe(agent.address.toLowerCase());
  });

  it("rejects an invalid node length", () => {
    expect(() => buildConsent({ ...baseConsent(), node: "0x1234" })).toThrow(
      /32-byte namehash/,
    );
  });
});
