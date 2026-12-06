/**
 * VeriGate Concordium constants.
 *
 * Contract index/subindex values come from the STEP 0 `contract_info` response
 * recorded in specs/DECISIONS.md. They are not inferred from an address.
 */

export const CONCORDIUM_NETWORK = "testnet" as const;

export const CIS8004_CONTRACT = { index: 12802, subindex: 0 } as const;
export const CIS8_CONTRACT = { index: 12801, subindex: 0 } as const;

export const CIS8004_REGISTER_RECEIVE = "CIS-8004.register";
export const CIS8004_SET_AGENT_URI_RECEIVE = "CIS-8004.setAgentURI";
export const CIS8004_SET_AGENT_WALLET_RECEIVE = "CIS-8004.setAgentWallet";
export const CIS8004_SET_METADATA_RECEIVE = "CIS-8004.setMetadata";
export const CIS8004_REVOKE_RECEIVE = "CIS-8004.revoke";
export const CIS8004_SET_EXTERNAL_REFERENCE_RECEIVE = "CIS-8004.setExternalReference";
export const CIS8_REGISTER_EXTERNAL_KEY_RECEIVE = "CIS-8.registerExternalKey";
export const CIS8_REVOKE_RECEIVE = "CIS-8.revoke";

/** Known mainnet genesis prefix that must never be accepted as testnet. */
export const CONCORDIUM_MAINNET_GENESIS_PREFIX = "9dd9ca4d19e9393877d2c44b70f89acb";

export const DEFAULT_AGENT_URI = "https://vektorg.github.io/verigate/cards/v1.json";
export const DEFAULT_CARD_V2_URI = "https://vektorg.github.io/verigate/cards/v2.json";

export function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`missing required environment variable ${name}`);
  return value;
}

export function optionalEnv(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

/** Remove an optional 0x prefix and lowercase hex. Never log the input. */
export function normaliseHex(value: string): string {
  return value.replace(/^0x/i, "").toLowerCase();
}

export function first32Hex(hex64: string): string {
  const normalised = normaliseHex(hex64);
  if (!/^[0-9a-f]{64}$/.test(normalised)) {
    throw new Error("expected a 32-byte hex value (64 hex characters)");
  }
  return normalised.slice(0, 32);
}

export function caipPrefixFromGenesis(genesisHashHex: string): string {
  const prefix = first32Hex(genesisHashHex);
  if (prefix === CONCORDIUM_MAINNET_GENESIS_PREFIX) {
    throw new Error("refusing mainnet genesis prefix for VeriGate testnet");
  }
  return `ccd:${prefix}`;
}
