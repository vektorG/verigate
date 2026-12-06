import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import {
  accountProofKey,
  accountsKey,
  agentContextKey,
  agentEndpointKey,
  agentRegistrationKey,
  paymentPreferenceKey,
  paymentPreferenceValue,
} from "../src/ens/keys.js";
import {
  decodeInteroperableAddresses,
  encodeInteroperableAddress,
} from "../src/ens/erc7930.js";

const REGISTRY = "0x1234567890abcdef1234567890abcdef12345678" as Address;
const REGISTRY_7930 = encodeInteroperableAddress({
  chainId: 11155111n,
  address: REGISTRY,
});
const USDC_SEPOLIA =
  "0x0001000003aa36a7141c7d4b196cb0c7b01d743fbc6116a902379c7238" as Hex;
const WETH_SEPOLIA =
  "0x0001000003aa36a714fff9976782d46cc05630d1f6ebab18b2324d6b14" as Hex;

describe("keys", () => {
  it("builds the ENSIP-25 agent-registration key with an ERC-7930 registry", () => {
    expect(agentRegistrationKey(REGISTRY_7930, 42n)).toBe(
      `agent-registration[${REGISTRY_7930}][42]`,
    );
    expect(agentRegistrationKey(REGISTRY_7930, "167")).toBe(
      `agent-registration[${REGISTRY_7930}][167]`,
    );
  });

  it("rejects a registry that is only a chain identifier", () => {
    const chainOnly = encodeInteroperableAddress({ chainId: 1n, address: null });
    expect(() => agentRegistrationKey(chainOnly, 1n)).toThrow(/include an address/);
  });

  it("builds ENSIP-26 agent-context and agent-endpoint keys", () => {
    expect(agentContextKey()).toBe("agent-context");
    expect(agentEndpointKey("web")).toBe("agent-endpoint[web]");
    expect(agentEndpointKey("mcp")).toBe("agent-endpoint[mcp]");
    expect(agentEndpointKey("a2a")).toBe("agent-endpoint[a2a]");
  });

  it("builds ENSIP-28 accounts keys with base-10 chain id and lowercase account", () => {
    const account = "0xAaBbCcDdEeFf00112233445566778899AABBCCDD" as Address;
    expect(accountsKey(11155111n)).toBe("accounts[11155111]");
    expect(accountsKey("11155111")).toBe("accounts[11155111]");
    expect(accountProofKey(11155111n, account)).toBe(
      "accounts[11155111][0xaabbccddeeff00112233445566778899aabbccdd]",
    );
    expect(() => accountsKey("011155111")).toThrow(/leading zeros/);
  });

  it("builds the ENSIP-31 key and concatenates entries without separators", () => {
    expect(paymentPreferenceKey()).toBe("payment-preference");
    const value = paymentPreferenceValue([USDC_SEPOLIA, WETH_SEPOLIA]);
    expect(value).toBe(
      "0x0001000003aa36a7141c7d4b196cb0c7b01d743fbc6116a902379c72380001000003aa36a714fff9976782d46cc05630d1f6ebab18b2324d6b14",
    );
    expect(value.slice(2)).not.toContain("0x");
    const entries = decodeInteroperableAddresses(value);
    expect(entries.map((entry) => entry.address?.toLowerCase())).toEqual([
      "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238",
      "0xfff9976782d46cc05630d1f6ebab18b2324d6b14",
    ]);
  });

  it("preserves preference order and allows an empty list", () => {
    expect(paymentPreferenceValue([])).toBe("0x");
    const reversed = paymentPreferenceValue([WETH_SEPOLIA, USDC_SEPOLIA]);
    expect(reversed.startsWith(WETH_SEPOLIA)).toBe(true);
    expect(reversed.endsWith(USDC_SEPOLIA.slice(2))).toBe(true);
  });
});
