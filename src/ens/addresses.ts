/**
 * Canonical ENSv2 Sepolia addresses.
 *
 * Source: https://docs.ens.domains/learn/deployments (retrieved 2026-12-03),
 * pinned to ensdomains/contracts-v2 commit
 * 07e55a056f5b6a9c90119f501bdd05714e67dddd:
 * https://github.com/ensdomains/contracts-v2/tree/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/deployments/sepolia
 *
 * The Universal Resolver is a proxy at the same address on mainnet and Sepolia;
 * selecting the Sepolia chain in viem is the only configuration needed.
 */

export const SOURCE_RETRIEVED_AT = "2026-12-03" as const;

/** ETHRegistrar (commit/reveal, ERC20 payment). Source: Sepolia deployments table. */
export const ETH_REGISTRAR =
  "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3" as const;

/** ETHRegistry (PermissionedRegistry holding .eth names). Source: Sepolia deployments table. */
export const ETH_REGISTRY =
  "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4" as const;

/** UniversalResolverV2 proxy. Source: Sepolia deployments table. */
export const UNIVERSAL_RESOLVER_V2 =
  "0x24e1d8e068620b647ca097f961a61055f4f42d72" as const;

/** PermissionedResolver implementation used behind per-name UUPS proxies. Source: Sepolia deployments table. */
export const PERMISSIONED_RESOLVER_IMPL =
  "0x115eb53f0c60696633855f90b138178fb40b2b2c" as const;

/** MockUSDC on Sepolia, 6 decimals (read on-chain 2026-12-03). Source: Sepolia deployments table. */
export const MOCK_USDC =
  "0x240b0316df57887dbbe58b586508b19e633a14aa" as const;
export const MOCK_USDC_DECIMALS = 6 as const;

/** VerifiableFactory used to deploy per-owner resolver proxies. Source: Sepolia deployments table. */
export const VERIFIABLE_FACTORY =
  "0xda70306c98e97ece36f997a21368e53298572991" as const;

/** StandardRentPriceOracle used by ETHRegistrar. Source: Sepolia deployments table. */
export const STANDARD_RENT_PRICE_ORACLE =
  "0x8196665d4ca7488b6474a9ec8e7d2719fb42263a" as const;

export const ENS_CHAIN_ID = 11155111 as const;

/** Names registered by TASK #1 (both >= 5 characters). */
export const ALPHA_NAME = "mfleet-alpha.eth" as const;
export const BETA_NAME = "mfleet-beta.eth" as const;

/** 1 year in seconds, the registration duration required by TASK #1. */
export const ONE_YEAR_SECONDS = 31_536_000n;
