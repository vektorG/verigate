import { describe, expect, it } from "vitest";
import { dnsEncode, ethLabel, labelhash, namehash } from "../src/ens/dns.js";

const ETH_NAMEHASH =
  "0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae";
const ETH_LABELHASH =
  "0x4f5b812789fc606be1b3b16908db13fc7a9adf7ca72641f84d75b47069d3d7f0";

describe("dns", () => {
  it("DNS-encodes a name as length-prefixed labels with a trailing zero", () => {
    expect(dnsEncode("eth")).toBe("0x0365746800");
    expect(dnsEncode("mfleet-alpha.eth")).toBe(
      "0x0c6d666c6565742d616c7068610365746800",
    );
  });

  it("DNS encoding differs from namehash", () => {
    expect(dnsEncode("eth")).not.toBe(namehash("eth"));
  });

  it("returns the known namehash for eth", () => {
    expect(namehash("eth")).toBe(ETH_NAMEHASH);
  });

  it("returns the known labelhash for eth", () => {
    expect(labelhash("eth")).toBe(ETH_LABELHASH);
  });

  it("normalises before hashing/encoding", () => {
    expect(namehash("ETH")).toBe(ETH_NAMEHASH);
    expect(dnsEncode("ETH")).toBe(dnsEncode("eth"));
  });

  it("extracts the .eth label", () => {
    expect(ethLabel("mfleet-alpha.eth")).toBe("mfleet-alpha");
    expect(() => ethLabel("mfleet-alpha.xyz")).toThrow(/not a \.eth name/);
  });
});
