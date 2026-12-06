import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { captured } from "../src/lib/captured";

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
