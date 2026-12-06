import type { Address, Hex } from "viem";
import rawCaptured from "../data/captured.json";

export type ProvenanceMeta = {
  sourceFile: string;
  txHash?: string;
  capturedAt: string;
};

export type DecodedPayload = {
  deadline: string;
  commandTypes: number[];
  commands: string[];
  amountIn: string;
  amountOutMin: string;
  recipient: Address;
  path: { tokenIn: Address; tokenOut: Address; fee: number }[];
  minHopPriceX36: string[];
};

export type CapturedVerdict = {
  ok: boolean;
  code?: string;
  details?: string;
  trace?: { step: string; verdict: string; code?: string; details?: Record<string, unknown> }[];
  diagnostics?: { code: string; details: string }[];
};

export type Payload = {
  label: string;
  calldata: Hex;
  decoded: DecodedPayload;
  verdict: CapturedVerdict;
  chainCall: string;
  broadcast: boolean;
  diff?: { commandIndex: number; command: string; field: string; before: string; after: string };
  txHash?: string;
  explorer?: string;
  provenance: ProvenanceMeta;
};

export type Attack = {
  id: string;
  label: string;
  expected: string;
  calldata: Hex;
  decoded: DecodedPayload;
  verdict: CapturedVerdict;
  apiQuote?: { amountOut: string };
  provenance: ProvenanceMeta;
};

export type EnsName = {
  name: string;
  label: string;
  labelhash: Hex;
  namehash: Hex;
  owner: Address;
  resolver: Address;
  address: Address;
  records: {
    text: Record<string, string>;
    data: Record<string, string>;
  };
  registrationTx: { hash: Hex; block: number; status: string; explorer: string };
  provenance: ProvenanceMeta;
};

export type CapturedData = {
  schemaVersion: number;
  generatedAt: string;
  chain: { chainId: number; name: string };
  sources: Record<string, { sourceFile: string; capturedAt: string }>;
  verifyNow: string;
  mandate: {
    owner: Address;
    agent: Address;
    tokenIn: Address;
    tokenOut: Address;
    maxAmountIn: string;
    minAmountOut: string;
    allowedRouter: Address;
    recipient: Address;
    deadline: string;
    nonce: string;
    signature: Hex;
    provenance: ProvenanceMeta;
  };
  quotes: {
    api: { tokenIn: Address; tokenOut: Address; amountIn: string; amountOut: string; source: string };
    onchain: { tokenIn: Address; tokenOut: Address; amountIn: string; amountOut: string; source: string };
    divergenceBps: string;
    toleranceBps: string;
    routeFee: number;
    quoterV2: {
      fee100: { fee: number; amountOut: string; sqrtPriceX96After: string; initializedTicksCrossed: number; gasEstimate: string };
      fee3000: { fee: number; amountOut: string; sqrtPriceX96After: string; initializedTicksCrossed: number; gasEstimate: string };
    };
    provenance: ProvenanceMeta;
  };
  raw: Payload;
  hardened: Payload;
  attacks: Attack[];
  swap: {
    hash: Hex;
    block: string;
    status: string;
    gasUsed: string;
    effectiveGasPrice: string;
    explorer: string;
    agentBWethBefore: string;
    agentBWethAfter: string;
    agentBWethDelta: string;
    minAmountOut: string;
    poolBefore: { address: Address; liquidity: string; sqrtPriceX96: string; tick: number };
    poolAfter: { address: Address; liquidity: string; sqrtPriceX96: string; tick: number };
    provenance: ProvenanceMeta;
  };
  permits: { key: string; hash: Hex; block: string; status: string; explorer: string; provenance: ProvenanceMeta }[];
  ens: {
    contracts: Record<string, Address>;
    names: EnsName[];
    agentRegistry: {
      address: Address;
      owner: Address;
      agents: Record<string, { address: Address; agentId: number }>;
      agentIds: Record<string, string>;
      provenance: ProvenanceMeta;
    };
    phaseA: {
      description: string;
      succeedTx: { hash: Hex; block: number; status: string; explorer: string };
      grantTx: { hash: Hex; block: number; status: string; explorer: string };
      value: string;
      provenance: ProvenanceMeta;
    };
    phaseB: {
      description: string;
      revertTx: { hash: Hex; block: number; status: string; explorer: string };
      revertData: Hex;
      revertError: string;
      betaValueAfter: string;
      resolverA: Address;
      resolverB: Address;
      provenance: ProvenanceMeta;
    };
  };
  pools: {
    fee: number;
    address: Address;
    liquidity: string;
    sqrtPriceX96: string;
    tick: number;
    provenance: ProvenanceMeta;
  }[];
  ledger: {
    path: string;
    spentBefore: string;
    added: string;
    spentAfter: string;
    date: string;
    provenance: ProvenanceMeta;
  };
  transactions: { key: string; kind: string; hash: Hex; block: string; status: string; explorer: string; provenance: ProvenanceMeta }[];
  agentTxs: { key: string; kind: string; hash: Hex; block: string; status: string; explorer: string; provenance: ProvenanceMeta }[];
  links: { github: string; explorerTx: string; explorerAddress: string };
};

export const captured = rawCaptured as unknown as CapturedData;

export const EXPLORER_TX = captured.links.explorerTx;
export const EXPLORER_ADDRESS = captured.links.explorerAddress;
export const GITHUB_URL = captured.links.github;
