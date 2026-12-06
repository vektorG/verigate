import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import {
  concatInteroperableAddresses,
  decodeInteroperableAddress,
  decodeInteroperableAddresses,
  encodeInteroperableAddress,
} from "../src/ens/erc7930.js";

const USDC_MAINNET = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as Address;
const USDC_SEPOLIA = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as Address;
const WETH_SEPOLIA = "0xfff9976782d46cc05630d1f6ebab18b2324d6b14" as Address;

const USDC_MAINNET_7930 =
  "0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48" as Hex;
const NATIVE_MAINNET_7930 = "0x00010000010100" as Hex;
const USDC_SEPOLIA_7930 =
  "0x0001000003aa36a7141c7d4b196cb0c7b01d743fbc6116a902379c7238" as Hex;
const WETH_SEPOLIA_7930 =
  "0x0001000003aa36a714fff9976782d46cc05630d1f6ebab18b2324d6b14" as Hex;

describe("erc7930", () => {
  it("reproduces the documented mainnet USDC vector byte-exactly", () => {
    expect(
      encodeInteroperableAddress({ chainId: 1n, address: USDC_MAINNET }),
    ).toBe(USDC_MAINNET_7930);
  });

  it("reproduces the documented native mainnet vector byte-exactly", () => {
    expect(
      encodeInteroperableAddress({ chainId: 1n, address: null }),
    ).toBe(NATIVE_MAINNET_7930);
  });

  it("reproduces the Sepolia USDC vector", () => {
    expect(
      encodeInteroperableAddress({ chainId: 11155111n, address: USDC_SEPOLIA }),
    ).toBe(USDC_SEPOLIA_7930);
  });

  it("reproduces the Sepolia WETH vector", () => {
    expect(
      encodeInteroperableAddress({ chainId: 11155111n, address: WETH_SEPOLIA }),
    ).toBe(WETH_SEPOLIA_7930);
  });

  it("round-trips a Sepolia token address", () => {
    const decoded = decodeInteroperableAddress(USDC_SEPOLIA_7930);
    expect(decoded.version).toBe(1);
    expect(decoded.chainType).toBe(0);
    expect(decoded.chainReference).toBe("0xaa36a7");
    expect(decoded.chainId).toBe(11155111n);
    expect(decoded.address?.toLowerCase()).toBe(USDC_SEPOLIA.toLowerCase());
    expect(decoded.byteLength).toBe(USDC_SEPOLIA_7930.length / 2 - 1);
  });

  it("decodes the native (addrLen 0) case", () => {
    const decoded = decodeInteroperableAddress(NATIVE_MAINNET_7930);
    expect(decoded.chainId).toBe(1n);
    expect(decoded.address).toBeNull();
    expect(decoded.chainReference).toBe("0x01");
  });

  it("rejects a wrong-length address on encode", () => {
    expect(() =>
      encodeInteroperableAddress({ chainId: 1n, address: "0x1234" }),
    ).toThrow(/20 bytes/);

    expect(() =>
      encodeInteroperableAddress({
        chainId: 1n,
        address: "0x1234567890abcdef1234567890abcdef1234567890" as Address,
      }),
    ).toThrow(/20 bytes/);
  });

  it("rejects a wrong-length EVM address on decode", () => {
    // version 1, EVM, chainRef len 1 (0x01), addrLen 19, 19 bytes
    const malformed =
      "0x00010000010113112233445566778899aabbccddeeff0011223344" as Hex;
    expect(() => decodeInteroperableAddress(malformed)).toThrow(
      /invalid EVM address length/,
    );
  });

  it("rejects trailing bytes in a single-address decode", () => {
    expect(() =>
      decodeInteroperableAddress(`${USDC_MAINNET_7930}00` as Hex),
    ).toThrow(/trailing bytes/);
  });

  it("parses concatenated ENSIP-31 entries in order", () => {
    const concatenated = concatInteroperableAddresses([
      USDC_SEPOLIA_7930,
      WETH_SEPOLIA_7930,
    ]);
    expect(concatenated).toBe(
      `${USDC_SEPOLIA_7930}${WETH_SEPOLIA_7930.slice(2)}`,
    );
    const entries = decodeInteroperableAddresses(concatenated);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.address?.toLowerCase()).toBe(USDC_SEPOLIA.toLowerCase());
    expect(entries[1]!.address?.toLowerCase()).toBe(WETH_SEPOLIA.toLowerCase());
  });
});
