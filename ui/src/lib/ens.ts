import {
  createPublicClient,
  decodeAbiParameters,
  encodeFunctionData,
  fallback,
  http,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import {
  accountsKey,
  accountProofKey,
  agentContextKey,
  agentEndpointKey,
  agentRegistrationKey,
  decodeInteroperableAddresses,
  dnsEncode,
  namehash,
  paymentPreferenceKey,
} from "../../../src/browser";
import { captured } from "./captured";

/**
 * Public Sepolia fallbacks. Judges may open the console from networks where a
 * single RPC is blocked, so each call retries with backoff and then moves to
 * the next provider. No wallet, signing, or broadcasting is involved.
 */
export const RPC_URLS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://sepolia.drpc.org",
  "https://1rpc.io/sepolia",
] as const;

export const publicClient = createPublicClient({
  chain: sepolia,
  transport: fallback(
    RPC_URLS.map((url) =>
      http(url, {
        timeout: 12_000,
        retryCount: 2,
        retryDelay: 250,
      }),
    ),
    { retryCount: 2, retryDelay: 250 },
  ),
});

const resolverAbi = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes)",
]);

const ethResolverReadAbi = parseAbi([
  "function text(bytes32 node, string key) view returns (string)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
]);

const agentRegistryAbi = parseAbi([
  "function ownerOf(uint256 agentId) view returns (address)",
]);

const CHAIN_ID = captured.chain.chainId;
const REGISTRY = captured.ens.agentRegistry.address as Address;
const AGENT_REGISTRATION_KEY = (agentId: string): string => {
  const name = captured.ens.names[0];
  const key = name
    ? Object.keys(name.records.text).find((entry) =>
        entry.startsWith("agent-registration["),
      )
    : undefined;
  if (key === undefined) {
    return `agent-registration[][${agentId}]`;
  }
  const registryPart = key.slice("agent-registration[".length, key.indexOf("]["));
  return agentRegistrationKey(registryPart as Hex, agentId);
};

export interface LiveNameRead {
  name: string;
  status: "reading" | "live" | "error";
  error?: string;
  resolvedAddress?: Address;
  resolver?: Address;
  text: Record<string, string>;
  data: Record<string, Hex>;
  decoded: {
    registrationRegistry?: string;
    registrationAgentId?: string;
    agentAddress?: Address;
    accountProof?: Hex;
    paymentPreference?: { chainId: string; address: string | null }[];
  };
  agentRegistryOwner?: Address;
}

function asResolverResult(raw: Hex, kind: "text" | "data"): string {
  if (kind === "text") {
    const [value] = decodeAbiParameters([{ type: "string" }], raw);
    return value as string;
  }
  const [value] = decodeAbiParameters([{ type: "bytes" }], raw);
  return value as Hex;
}

async function resolverRead(
  resolver: Address,
  name: string,
  kind: "text" | "data",
  key: string,
): Promise<string> {
  const node = namehash(name) as Hex;
  const inner =
    kind === "text"
      ? encodeFunctionData({
          abi: ethResolverReadAbi,
          functionName: "text",
          args: [node, key],
        })
      : encodeFunctionData({
          abi: ethResolverReadAbi,
          functionName: "data",
          args: [node, key],
        });
  const raw = await publicClient.readContract({
    address: resolver,
    abi: resolverAbi,
    functionName: "resolve",
    args: [dnsEncode(name), inner],
  });
  return asResolverResult(raw, kind);
}

async function safe<T>(promise: Promise<T>): Promise<T | undefined> {
  try {
    return await promise;
  } catch {
    return undefined;
  }
}

export async function readLiveName(params: {
  name: string;
  agentId: string;
  resolverHint?: Address;
}): Promise<LiveNameRead> {
  const { name, agentId } = params;
  const text: Record<string, string> = {};
  const data: Record<string, Hex> = {};
  const decoded: LiveNameRead["decoded"] = {};

  try {
    const [address, resolver] = await Promise.all([
      publicClient.getEnsAddress({ name }),
      publicClient.getEnsResolver({ name }),
    ]);
    const resolvedResolver = resolver ?? params.resolverHint;

    const textKeys = [
      agentContextKey(),
      agentEndpointKey("web"),
      AGENT_REGISTRATION_KEY(agentId),
    ];
    const dataKeys = [
      accountsKey(CHAIN_ID),
      accountProofKey(CHAIN_ID, address ?? captured.mandate.agent),
      paymentPreferenceKey(),
    ];

    if (resolvedResolver !== undefined) {
      await Promise.all([
        ...textKeys.map(async (key) => {
          const value = await safe(resolverRead(resolvedResolver, name, "text", key));
          if (value !== undefined) text[key] = value;
        }),
        ...dataKeys.map(async (key) => {
          const value = await safe(resolverRead(resolvedResolver, name, "data", key));
          if (value !== undefined) data[key] = value as Hex;
        }),
      ]);
    }

    const registrationKey = textKeys[2];
    if (registrationKey !== undefined) {
      const match = /^agent-registration\[(0x[0-9a-fA-F]+)\]\[(.+)\]$/.exec(
        registrationKey,
      );
      if (match) {
        decoded.registrationRegistry = match[1]!;
        decoded.registrationAgentId = match[2]!;
      }
    }

    const accounts = data[accountsKey(CHAIN_ID)];
    if (accounts !== undefined) {
      try {
        const [agentAddress] = decodeAbiParameters([{ type: "address" }], accounts);
        decoded.agentAddress = agentAddress as Address;
      } catch {
        /* leave undecoded */
      }
    }
    const proof = data[accountProofKey(CHAIN_ID, address ?? captured.mandate.agent)];
    if (proof !== undefined) decoded.accountProof = proof;

    const preference = data[paymentPreferenceKey()];
    if (preference !== undefined) {
      try {
        decoded.paymentPreference = decodeInteroperableAddresses(preference).map(
          (entry) => ({
            chainId: entry.chainId.toString(),
            address: entry.address,
          }),
        );
      } catch {
        /* leave undecoded */
      }
    }

    const ownerOf = await safe(
      publicClient.readContract({
        address: REGISTRY,
        abi: agentRegistryAbi,
        functionName: "ownerOf",
        args: [BigInt(agentId)],
      }),
    );

    return {
      name,
      status: "live",
      ...(address !== null ? { resolvedAddress: address } : {}),
      ...(resolvedResolver !== undefined ? { resolver: resolvedResolver } : {}),
      text,
      data,
      decoded,
      ...(ownerOf !== undefined ? { agentRegistryOwner: ownerOf } : {}),
    };
  } catch (error) {
    return {
      name,
      status: "error",
      error: error instanceof Error ? error.message : String(error),
      text,
      data,
      decoded,
    };
  }
}

export async function readPoolLiquidity(
  pool: Address,
): Promise<{ liquidity: bigint; tick: number }> {
  const abi = parseAbi([
    "function liquidity() view returns (uint128)",
    "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  ]);
  const [liquidity, slot0] = await Promise.all([
    publicClient.readContract({ address: pool, abi, functionName: "liquidity" }),
    publicClient.readContract({ address: pool, abi, functionName: "slot0" }),
  ]);
  return { liquidity, tick: Number(slot0[1]) };
}
