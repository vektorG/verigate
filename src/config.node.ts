import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  MIN_UNIVERSAL_ROUTER_SDK_VERSION,
  MIN_VIEM_VERSION,
  compareVersions,
} from "./config.js";

/**
 * Node-only R1 version guard.
 *
 * The verifier and every browser-safe module import `config.ts`, which has no
 * Node built-ins. CLI scripts and readiness import this module to assert the
 * installed package versions before any network or signing action.
 */
const requirePackage = createRequire(import.meta.url);

function readInstalledVersion(pkg: string): string {
  // Some packages do not export "./package.json"; walk up from the resolved
  // entry point until we find the matching package root.
  let dir = dirname(requirePackage.resolve(pkg));
  for (;;) {
    const candidate = join(dir, "package.json");
    if (existsSync(candidate)) {
      const pkgJson = JSON.parse(readFileSync(candidate, "utf8")) as {
        name?: unknown;
        version?: unknown;
      };
      if (pkgJson.name === pkg) {
        if (typeof pkgJson.version !== "string") {
          throw new Error(`[MandateFleet] Unable to read installed version of ${pkg}`);
        }
        return pkgJson.version;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`[MandateFleet] Unable to locate package.json for ${pkg}`);
    }
    dir = parent;
  }
}

export const VIEM_VERSION = readInstalledVersion("viem");
export const UNIVERSAL_ROUTER_SDK_VERSION = readInstalledVersion(
  "@uniswap/universal-router-sdk",
);

function assertMinimum(pkg: string, installed: string, minimum: string): void {
  if (compareVersions(installed, minimum) < 0) {
    throw new Error(
      `[MandateFleet] ${pkg} ${installed} is below the required minimum ${minimum}. ` +
        `Install ${pkg}@>=${minimum} (TASK-00 R1). ` +
        (pkg === "viem"
          ? "Older viem targets the old ENS Universal Resolver and returns null on Sepolia."
          : "Older universal-router-sdk silently drops minHopPriceX36 from UR 2.1.2 calldata."),
    );
  }
}

// R1: asserted at module load, before any CLI action.
assertMinimum("viem", VIEM_VERSION, MIN_VIEM_VERSION);
assertMinimum(
  "@uniswap/universal-router-sdk",
  UNIVERSAL_ROUTER_SDK_VERSION,
  MIN_UNIVERSAL_ROUTER_SDK_VERSION,
);

export * from "./config.js";
