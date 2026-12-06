/**
 * Browser-safe configuration constants.
 *
 * R1 version assertions were intentionally moved to `config.node.ts`: this
 * module is imported by the shared verifier, which must run unchanged in the
 * browser bundle (no `node:fs`, `node:module`, or environment access).
 */

/**
 * Hard minimum versions (TASK-00 R1).
 *
 * - viem >= 2.35.0: older releases target the legacy ENS Universal Resolver and
 *   return null for names such as ur.integration-tests.eth on Sepolia.
 * - @uniswap/universal-router-sdk >= 5.12.0: first release that decodes Universal
 *   Router 2.1.2 calldata (including the per-hop minHopPriceX36 array).
 */
export const MIN_VIEM_VERSION = "2.35.0";
export const MIN_UNIVERSAL_ROUTER_SDK_VERSION = "5.12.0";

function versionParts(version: string): number[] {
  return version
    .trim()
    .replace(/^v/i, "")
    .split("-")[0]!
    .split(".")
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

/** Returns < 0 when a < b, 0 when equal, > 0 when a > b. */
export function compareVersions(a: string, b: string): number {
  const pa = versionParts(a);
  const pb = versionParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Chain / deployment constants
// Source: Uniswap Sepolia deployment addresses and the
// @uniswap/universal-router-sdk CHAIN_CONFIGS[11155111] table (v5.12.0+).
// ---------------------------------------------------------------------------

export const CHAIN_ID = 11155111;
export const CHAIN_NAME = "Sepolia";

/** Universal Router v2.1.2 on Sepolia. Source: Uniswap docs + UR SDK CHAIN_CONFIGS. */
export const UNIVERSAL_ROUTER_2_1_2 =
  "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3" as const;

/** SwapRouter02 on Sepolia. Source: Uniswap Sepolia deployment addresses. */
export const SWAP_ROUTER02 =
  "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E" as const;

/** QuoterV2 on Sepolia. Source: Uniswap Sepolia deployment addresses. */
export const QUOTER_V2 =
  "0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3" as const;

/**
 * Uniswap V3 Factory on Sepolia.
 * Source: https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments
 * (retrieved 2026-12-04; table row "UniswapV3Factory", Sepolia column).
 */
export const V3_FACTORY =
  "0x0227628f3F023bb0B980b67D528571c95c6DaC1c" as const;

/** Uniswap V3 WETH/USDC 0.30% pool on Sepolia. Source: Factory.getPool verified on-chain. */
export const V3_POOL_WETH_USDC_3000 =
  "0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50" as const;

/** Uniswap V3 WETH/USDC 0.01% pool on Sepolia. Source: Factory.getPool verified on-chain. */
export const V3_POOL_WETH_USDC_100 =
  "0xFeEd501c2B21D315F04946F85fC6416B640240b5" as const;

/** Fee tiers allowed by PATCH #2b R6. */
export const V3_FEE_TIERS = [100, 3000] as const;

/** USDC on Sepolia (6 decimals). Source: Circle Sepolia USDC address. */
export const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as const;
export const USDC_DECIMALS = 6;

/** WETH on Sepolia (18 decimals). Source: Uniswap Sepolia deployment addresses. */
export const WETH = "0xfff9976782d46cc05630d1f6ebab18b2324d6b14" as const;
export const WETH_DECIMALS = 18;

/** Permit2 canonical address (all EVM chains). Source: Uniswap Permit2 docs. */
export const PERMIT2 =
  "0x000000000022D473030F116dDEE9F6B43aC78BA3" as const;

/** Primary type and domain for the owner-signed EIP-712 mandate (TASK-00). */
export const MANDATE_DOMAIN_NAME = "MandateFleet" as const;
export const MANDATE_DOMAIN_VERSION = "1" as const;

/** V3 fee tier for the WETH/USDC pool above, in hundredths of a bip. */
export const V3_FEE_WETH_USDC = 3000 as const;

/**
 * Default daily spend ceiling in base units of tokenIn (WETH, 18 decimals).
 * 10 WETH. Configurable per verification call; kept here so policy has no
 * literal economic constants. TASK-00 does not define a mandate field for it.
 */
export const DEFAULT_DAILY_CAP = 10n * 10n ** 18n;

/** Default quote divergence tolerance (R6), in basis points. */
export const DEFAULT_QUOTE_TOLERANCE_BPS = 50;

/** Directory for the persistent spend ledger; overridable via DATA_DIR. */
export const DEFAULT_DATA_DIR = "./data";
export const LEDGER_FILENAME = "spend-ledger.json";
