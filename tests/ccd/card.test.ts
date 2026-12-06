import { describe, expect, it, vi } from "vitest";

import {
  applyFirstPassFields,
  canonicalJson,
  fetchCardBytes,
  sha256Hex,
  type AgentCard,
} from "../../src/ccd/card.js";

describe("agent card canonical bytes", () => {
  it("sorts keys recursively and is stable", () => {
    const left = canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } });
    const right = canonicalJson({ a: { c: [3, { y: 2, z: 1 }], d: 2 }, b: 1 });
    expect(left).toBe(right);
    expect(left.endsWith("\n")).toBe(true);
  });

  it("hashes the exact served bytes, including the trailing newline", () => {
    const bytes = canonicalJson({ name: "VeriGate" });
    expect(sha256Hex(bytes)).toBe(
      "2bb23048cfa2650933fe6043d8c0c7a8c576aba6c1fc2a9b5c7a0c3b87bd1a13",
    );
    expect(sha256Hex(bytes)).not.toBe(sha256Hex(bytes.trim()));
  });

  it("sets first-pass ERC-8004 fields without dropping the badge", () => {
    const card: AgentCard = {
      name: "VeriGate",
      capabilities: { extensions: [{ params: { tokenAddress: null } }] },
    };
    const next = applyFirstPassFields(card);
    expect(next.x402Support).toBe(false);
    expect(next.active).toBe(true);
    expect(next.capabilities).toEqual(card.capabilities);
    expect(card.x402Support).toBeUndefined();
  });

  it("fetches and hashes response bytes verbatim", async () => {
    const body = '{\n  "name": "VeriGate"\n}\n';
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(body, { status: 200, headers: { "content-type": "application/json" } }),
    );
    const fetched = await fetchCardBytes("https://example.test/cards/v1.json");
    expect(fetched.sha256).toBe(sha256Hex(body));
    expect(Buffer.from(fetched.bytes).toString("utf8")).toBe(body);
    spy.mockRestore();
  });

  it("rejects a non-200 card fetch", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("missing", { status: 404 }));
    await expect(fetchCardBytes("https://example.test/cards/v1.json")).rejects.toThrow(
      /HTTP 404/,
    );
    spy.mockRestore();
  });
});
