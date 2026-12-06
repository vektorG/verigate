import { describe, expect, it } from "vitest";
import { hexToBytes, verifyMessage, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import {
  buildCis8CanonicalBytes,
  externalKeyForAgentA,
  getAgentAPublicKey,
  signCanonicalBytes,
  CIS8_EXTERNAL_NAMESPACE,
  CIS8_KEY_TYPE,
  CIS8_PROOF_SCHEME,
} from "../../src/ccd/cis8.js";
import type { ConcordiumMcpClient } from "../../src/ccd/mcp.js";

const TEST_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const TEST_ACCOUNT = "3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E";

describe("CIS-8 external key", () => {
  it("derives AGENT_A's 65-byte uncompressed public key and asserts the format", () => {
    const publicKey = getAgentAPublicKey(TEST_KEY);
    expect(publicKey).toHaveLength(130);
    expect(publicKey.startsWith("04")).toBe(true);
    expect(publicKey).toBe(privateKeyToAccount(TEST_KEY).publicKey.slice(2).toLowerCase());
  });

  it("rejects malformed private keys instead of emitting a guessed pubkey", () => {
    expect(() => getAgentAPublicKey("0x1234")).toThrow(/32-byte hex/);
    expect(() => getAgentAPublicKey("zz")).toThrow(/32-byte hex/);
  });

  it("sends the exact schema fields to build_cis8_canonical_bytes", async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const fake = {
      callBuildTool: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return {
          network: "testnet",
          byte_length: 1,
          bytes_hex: "00",
          contract_address: { index: 12801, subindex: 0 },
          genesis_hash: "00".repeat(32),
          prefix_utf8: "CIS-8/v1/canonical",
          next_step: "sign",
        };
      },
    } as unknown as ConcordiumMcpClient;

    const publicKey = getAgentAPublicKey(TEST_KEY);
    await buildCis8CanonicalBytes(fake, {
      concordiumAccount: TEST_ACCOUNT,
      externalPublicKeyHex: publicKey,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("build_cis8_canonical_bytes");
    expect(calls[0]?.args).toEqual({
      network: "testnet",
      concordium_account: TEST_ACCOUNT,
      external_namespace: CIS8_EXTERNAL_NAMESPACE,
      external_key_namespace: CIS8_EXTERNAL_NAMESPACE,
      external_key_type: CIS8_KEY_TYPE,
      external_public_key_hex: publicKey,
      proof_scheme: CIS8_PROOF_SCHEME,
    });
  });

  it("returns the same external-key shape used by build_cis8_register", () => {
    expect(externalKeyForAgentA(TEST_KEY)).toEqual({
      namespace: "eip155:11155111",
      key_type: "secp256k1-uncompressed",
      public_key_hex: getAgentAPublicKey(TEST_KEY),
    });
  });

  it("signs raw canonical bytes with Ethereum personal-sign and strips 0x", async () => {
    const message = "CIS-8/v1/canonical-test-only";
    const bytes = new TextEncoder().encode(message);
    const canonicalHex = Buffer.from(bytes).toString("hex");
    const signature = await signCanonicalBytes(canonicalHex, TEST_KEY);

    expect(signature.startsWith("0x")).toBe(false);
    expect(signature).toHaveLength(130);
    const account = privateKeyToAccount(TEST_KEY);
    expect(
      await verifyMessage({
        address: account.address,
        message: { raw: hexToBytes(`0x${canonicalHex}` as Hex) },
        signature: `0x${signature}` as Hex,
      }),
    ).toBe(true);
  });
});
