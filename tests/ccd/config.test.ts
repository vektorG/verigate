import { describe, expect, it } from "vitest";

import {
  CONCORDIUM_MAINNET_GENESIS_PREFIX,
  caipPrefixFromGenesis,
  first32Hex,
} from "../../src/ccd/config.js";

describe("Concordium testnet CAIP prefix", () => {
  it("derives ccd:<first 32 hex> from the testnet genesis hash", () => {
    const genesis =
      "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";
    expect(first32Hex(genesis)).toBe("4221332d34e1694168c2a0c0b3fd0f27");
    expect(caipPrefixFromGenesis(genesis)).toBe("ccd:4221332d34e1694168c2a0c0b3fd0f27");
  });

  it("refuses the mainnet genesis prefix", () => {
    const mainnet =
      "9dd9ca4d19e9393877d2c44b70f89acbfaf3f9c7f4f9e9e8c4e6f1b5d0c3a2e1";
    expect(CONCORDIUM_MAINNET_GENESIS_PREFIX).toBe("9dd9ca4d19e9393877d2c44b70f89acb");
    expect(() => caipPrefixFromGenesis(mainnet)).toThrow(/refusing mainnet/);
  });

  it("rejects anything that is not exactly 32 bytes of hex", () => {
    expect(() => first32Hex("abcd")).toThrow(/64 hex/);
    expect(() => first32Hex("zz".repeat(32))).toThrow(/64 hex/);
  });
});
