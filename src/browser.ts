/**
 * Browser-safe barrel.
 *
 * Only pure modules are exported. Excluded on purpose:
 * - core/ledger (node:fs)
 * - uniswap/api (API key / network client)
 * - anything reading .env or the filesystem
 *
 * The UI imports the SAME verifier code as the backend from this file; the
 * parity test proves identical verdict codes for the happy payload and attacks.
 */

export * from "./core/mandate.js";
export * from "./core/policy.js";
export * from "./core/calldata.js";
export * from "./core/verifier.js";
export * from "./core/trace.js";
export {
  ADDRESS_THIS,
  CONTRACT_BALANCE,
  CommandType,
  MSG_SENDER,
  checkCommands,
  parseUniversalRouterCall,
} from "./uniswap/commands.js";
export type {
  AllowedCommand,
  CommandVerdict,
  EffectiveRecipient,
  ParsedCall,
  ParsedCommand,
} from "./uniswap/commands.js";
export {
  summarizeParsedCall,
  verifyUniswapSwap,
} from "./uniswap/verify.js";
export type {
  DecodedCommandSummary,
  DecodedSwapSummary,
  Diagnostic,
  UniswapSwapTransaction,
  UniswapVerifyResult,
  VerifyUniswapOptions,
  VerifyUniswapRequest,
} from "./uniswap/verify.js";
export * from "./uniswap/harden.js";
export * from "./ens/erc7930.js";
export * from "./ens/dns.js";
export * from "./ens/keys.js";
export * from "./types.js";
