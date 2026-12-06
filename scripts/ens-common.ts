import "dotenv/config";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createRequire } from "node:module";
import {
  createPublicClient,
  createWalletClient,
  decodeAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  parseAbi,
  toHex,
  type Abi,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { namehash, normalize, packetToBytes } from "viem/ens";
import {
  ENS_CHAIN_ID,
  ETH_REGISTRY,
  ETH_REGISTRAR,
  MOCK_USDC,
  PERMISSIONED_RESOLVER_IMPL,
  UNIVERSAL_RESOLVER_V2,
  VERIFIABLE_FACTORY,
} from "../src/ens/addresses.js";
import {
  accountsKey,
  accountProofKey,
  agentContextKey,
  agentEndpointKey,
  agentRegistrationKey,
  paymentPreferenceKey,
  paymentPreferenceValue,
} from "../src/ens/keys.js";
import { encodeInteroperableAddress } from "../src/ens/erc7930.js";
import { signConsent } from "../src/ens/consent.js";

const require = createRequire(import.meta.url);

export const RPC_URL =
  process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
export const AGENT_CARD_URL = "https://github.com/vektorG/mandate-fleet";
export const PHASE_A_VALUE = "phase-a-shared-resolver-write";
export const PHASE_B_VALUE = "phase-b-unauthorized-write";

export const ZERO_ADDRESS =
  "0x0000000000000000000000000000000000000000" as Address;
export const ZERO_REFERRER =
  "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;
export const ONE_YEAR = 31_536_000n;
export const ROLES_ALL =
  0x1111111111111111111111111111111111111111111111111111111111111111n;

export const ROLE_SET_ADDRESS = 1n << 0n;
export const ROLE_SET_TEXT = 1n << 4n;
export const ROLE_SET_DATA = 1n << 24n;
export const ROLE_SET_RESOLVER = 1n << 24n;

export const USDC_SEPOLIA_7930 = encodeInteroperableAddress({
  chainId: BigInt(ENS_CHAIN_ID),
  address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
});
export const WETH_SEPOLIA_7930 = encodeInteroperableAddress({
  chainId: BigInt(ENS_CHAIN_ID),
  address: "0xfff9976782d46cc05630d1f6ebab18b2324d6b14",
});

export const publicClient = createPublicClient({
  chain: sepolia,
  transport: http(RPC_URL),
});

function envAccount(key: string): PrivateKeyAccount {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not set`);
  return privateKeyToAccount(value as Hex);
}

export const ownerAccount = envAccount("OWNER_PRIVATE_KEY");
export const agentAAccount = envAccount("AGENT_PRIVATE_KEY");
export const agentBAccount = envAccount("AGENT_B_PRIVATE_KEY");

const wallets = new Map<Address, ReturnType<typeof createWalletClient>>();
function walletFor(account: PrivateKeyAccount) {
  const existing = wallets.get(account.address);
  if (existing) return existing;
  const wallet = createWalletClient({
    account,
    chain: sepolia,
    transport: http(RPC_URL),
  });
  wallets.set(account.address, wallet);
  return wallet;
}

export function loadJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function saveJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

export interface TxRecord {
  hash: Hex;
  block: string;
  status: "success" | "reverted";
  explorer: string;
}

export function txRecord(receipt: TransactionReceipt): TxRecord {
  return {
    hash: receipt.transactionHash,
    block: receipt.blockNumber.toString(),
    status: receipt.status,
    explorer: `https://sepolia.etherscan.io/tx/${receipt.transactionHash}`,
  };
}

export async function sendTx(params: {
  account: PrivateKeyAccount;
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
  gas?: bigint;
  simulate?: boolean;
}): Promise<{ hash: Hex; receipt: TransactionReceipt }> {
  const abi = params.abi as Abi;
  if (params.simulate !== false) {
    await publicClient.simulateContract({
      account: params.account,
      address: params.address,
      abi,
      functionName: params.functionName,
      args: params.args,
    } as never);
  }
  const wallet = walletFor(params.account);
  const hash = await wallet.writeContract({
    account: params.account,
    address: params.address,
    abi,
    functionName: params.functionName,
    args: params.args,
    gas: params.gas,
  } as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" && params.simulate !== false) {
    throw new Error(`transaction reverted: ${hash}`);
  }
  return { hash, receipt };
}

export async function deployContract(params: {
  account: PrivateKeyAccount;
  abi: Abi;
  bytecode: Hex;
  args?: readonly unknown[];
}): Promise<{ hash: Hex; receipt: TransactionReceipt; address: Address }> {
  const wallet = walletFor(params.account);
  const hash = await wallet.deployContract({
    account: params.account,
    chain: sepolia,
    abi: params.abi,
    bytecode: params.bytecode,
    args: params.args,
  } as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`deploy reverted or missing address: ${hash}`);
  }
  return { hash, receipt, address: receipt.contractAddress };
}

export function compileAgentRegistry(): { abi: Abi; bytecode: Hex } {
  const solc = require("solc") as { compile: (input: string) => string };
  const source = readFileSync("contracts/AgentRegistry.sol", "utf8");
  const input = {
    language: "Solidity",
    sources: { "AgentRegistry.sol": { content: source } },
    settings: {
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input))) as {
    errors?: { severity: string; formattedMessage: string }[];
    contracts: Record<
      string,
      Record<string, { abi: Abi; evm: { bytecode: { object: string } } }>
    >;
  };
  const errors = (output.errors ?? []).filter((e) => e.severity === "error");
  if (errors.length > 0) {
    throw new Error(errors.map((e) => e.formattedMessage).join("\n"));
  }
  const contract = output.contracts["AgentRegistry.sol"]?.["AgentRegistry"];
  if (!contract) throw new Error("AgentRegistry artifact missing");
  return {
    abi: contract.abi,
    bytecode: `0x${contract.evm.bytecode.object}` as Hex,
  };
}

export const registrarAbi = parseAbi([
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function MAX_COMMITMENT_AGE() view returns (uint64)",
  "function MIN_REGISTER_DURATION() view returns (uint64)",
  "function GRACE_PERIOD() view returns (uint64)",
  "function ETH_REGISTRY() view returns (address)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256,uint256)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function commitmentAt(bytes32 commitment) view returns (uint64)",
  "function isAvailable(string label) view returns (bool)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
]);

export const registryAbi = parseAbi([
  "function getOwner(uint256 anyId) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function getExpiry(uint256 anyId) view returns (uint64)",
  "function getTokenId(uint256 anyId) view returns (uint256)",
  "function setResolver(uint256 anyId, address resolver)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
]);

export const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setAddress(bytes name, uint256 coinType, bytes value)",
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function multicall(bytes[] data) returns (bytes[])",
  "function resolve(bytes name, bytes data) view returns (bytes)",
  "function decodeSetter(bytes setter) pure returns (bytes arg, uint256 resource, uint256 roleBitmap)",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function roles(uint256 resource, address account) view returns (uint256)",
  "error EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)",
  "error EACCannotGrantRoles(uint256 resource, uint256 roleBitmap, address account)",
  "error UnsupportedResolverProfile(bytes4 selector)",
]);

export const factoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  "function proxyLogic() view returns (address)",
]);

export const usdcAbi = parseAbi([
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function mint(address account, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const agentRegistryAbi = parseAbi([
  "function nextAgentId() view returns (uint256)",
  "function registerAgent(address agent, string cardURI) returns (uint256)",
  "function ownerOf(uint256 agentId) view returns (address)",
  "function agentCard(uint256 agentId) view returns (string)",
  "function agentOf(uint256 agentId) view returns (address)",
  "event AgentRegistered(uint256 indexed agentId, address indexed owner, address agent, string cardURI)",
]);

export const ethResolverReadAbi = parseAbi([
  "function text(bytes32 node, string key) view returns (string)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
]);

export interface Commitment {
  label: string;
  owner: Address;
  secret: Hex;
  subregistry: Address;
  resolver: Address;
  duration: string;
  paymentToken: Address;
  referrer: Hex;
  commitment: Hex;
}

export interface EnsState {
  agentRegistry?: Address;
  agentIds?: { alpha: string; beta: string };
  sharedResolver?: Address;
  resolverA?: Address;
  resolverB?: Address;
  commits?: Record<
    string,
    { commitment: Hex; timestamp: string; tx: TxRecord }
  >;
  registrations?: Record<string, TxRecord>;
  phaseA?: { grantTx: TxRecord; writeTx: TxRecord; value: string };
  phaseB?: {
    resolverATx: TxRecord;
    resolverBTx: TxRecord;
    repointAlpha?: TxRecord;
    repointBeta?: TxRecord;
    grantTx: TxRecord;
    revertTx: TxRecord;
    revertData: Hex;
    revertError: string;
    betaValue: string;
  };
  transactions: Record<string, TxRecord>;
  records?: Record<
    string,
    { address: string; text: Record<string, string>; data: Record<string, string> }
  >;
}

export const STATE_PATH = "data/ens-state.json";
export const COMMITMENTS_PATH = "data/ens-commitments.json";
export const EVIDENCE_PATH = "data/ens-evidence.json";
export const DEPLOYMENTS_PATH = "deployments/11155111.json";
export const ARTIFACT_PATH = "deployments/AgentRegistry.json";

export function loadState(): EnsState {
  return loadJson<EnsState>(STATE_PATH, { transactions: {} });
}

export function saveState(state: EnsState): void {
  saveJson(STATE_PATH, state);
}

export function explorerTx(hash: Hex): string {
  return `https://sepolia.etherscan.io/tx/${hash}`;
}

export async function chainTimestamp(): Promise<bigint> {
  const block = await publicClient.getBlock({ blockTag: "latest" });
  return block.timestamp;
}

export async function waitForTimestamp(target: bigint): Promise<void> {
  for (;;) {
    const now = await chainTimestamp();
    if (now >= target) return;
    const waitMs = Number((target - now) * 1000n) + 1000;
    await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 5000)));
  }
}

export function dnsName(name: string): Hex {
  return toHex(packetToBytes(normalize(name)));
}

export function nodeOf(name: string): Hex {
  return namehash(normalize(name));
}

export interface RecordInput {
  name: string;
  agent: Address;
  agentId: bigint;
  agentRegistry: Address;
  expiresAt: bigint;
  signature: Hex;
}

export interface Records {
  addressValue: Hex;
  texts: { key: string; value: string }[];
  datas: { key: string; value: Hex }[];
}

export function buildRecords(input: RecordInput): Records {
  const registryErc7930 = encodeInteroperableAddress({
    chainId: BigInt(ENS_CHAIN_ID),
    address: input.agentRegistry,
  });
  const context = JSON.stringify(
    {
      version: "1",
      role: "MandateFleet policy-bound trading agent",
      ens: input.name,
      agentId: input.agentId.toString(),
      registry: input.agentRegistry,
      card: AGENT_CARD_URL,
      policy:
        "Executes only within a signed Mandate; verification is fail-closed; no self-escalation.",
    },
    null,
    2,
  );
  return {
    addressValue: input.agent,
    texts: [
      { key: agentContextKey(), value: context },
      { key: agentEndpointKey("web"), value: AGENT_CARD_URL },
      {
        key: agentRegistrationKey(registryErc7930, input.agentId),
        value: "1",
      },
    ],
    datas: [
      {
        key: accountsKey(ENS_CHAIN_ID),
        value: encodeParameters([{ type: "address" }], [input.agent]),
      },
      {
        key: accountProofKey(ENS_CHAIN_ID, input.agent),
        value: encodeParameters(
          [{ type: "uint256" }, { type: "bytes" }],
          [input.expiresAt, input.signature],
        ),
      },
      {
        key: paymentPreferenceKey(),
        value: paymentPreferenceValue([
          USDC_SEPOLIA_7930,
          WETH_SEPOLIA_7930,
        ]),
      },
    ],
  };
}

function encodeParameters(
  types: readonly { type: string }[],
  values: readonly unknown[],
): Hex {
  return encodeAbiParameters(types as never, values as never);
}

export async function makeSetterCalldata(
  key: string,
  value: string,
): Promise<Hex> {
  return encodeFunctionData({
    abi: resolverAbi,
    functionName: "setText",
    args: [dnsName(""), key, value],
  });
}

export async function buildRecordCalls(
  name: string,
  records: Records,
): Promise<Hex[]> {
  const dns = dnsName(name);
  const calls: Hex[] = [
    encodeFunctionData({
      abi: resolverAbi,
      functionName: "setAddress",
      args: [dns, 60n, records.addressValue],
    }),
  ];
  for (const text of records.texts) {
    calls.push(
      encodeFunctionData({
        abi: resolverAbi,
        functionName: "setText",
        args: [dns, text.key, text.value],
      }),
    );
  }
  for (const data of records.datas) {
    calls.push(
      encodeFunctionData({
        abi: resolverAbi,
        functionName: "setData",
        args: [dns, data.key, data.value],
      }),
    );
  }
  return calls;
}

export async function resolverRead(
  resolver: Address,
  name: string,
  kind: "text" | "data" | "addr",
  key: string,
): Promise<string> {
  const call =
    kind === "text"
      ? encodeFunctionData({
          abi: ethResolverReadAbi,
          functionName: "text",
          args: [nodeOf(name), key],
        })
      : kind === "data"
        ? encodeFunctionData({
            abi: ethResolverReadAbi,
            functionName: "data",
            args: [nodeOf(name), key],
          })
        : encodeFunctionData({
            abi: ethResolverReadAbi,
            functionName: "addr",
            args: [nodeOf(name), 60n],
          });
  const raw = await publicClient.readContract({
    address: resolver,
    abi: resolverAbi,
    functionName: "resolve",
    args: [dnsName(name), call],
  });
  if (kind === "text") {
    const [value] = decodeAbiParameters([{ type: "string" }], raw);
    return value as string;
  }
  const [value] = decodeAbiParameters([{ type: "bytes" }], raw);
  return value as string;
}

export async function roleCheck(
  resolver: Address,
  account: Address,
): Promise<{
  address: boolean;
  text: boolean;
  data: boolean;
  rootBitmap: bigint;
  factoryBitmap: bigint;
}> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const [address, text, data, rootBitmap, factoryBitmap] =
        await Promise.all([
          publicClient.readContract({
            address: resolver,
            abi: resolverAbi,
            functionName: "hasRootRoles",
            args: [ROLE_SET_ADDRESS, account],
          }),
          publicClient.readContract({
            address: resolver,
            abi: resolverAbi,
            functionName: "hasRootRoles",
            args: [ROLE_SET_TEXT, account],
          }),
          publicClient.readContract({
            address: resolver,
            abi: resolverAbi,
            functionName: "hasRootRoles",
            args: [ROLE_SET_DATA, account],
          }),
          publicClient.readContract({
            address: resolver,
            abi: resolverAbi,
            functionName: "roles",
            args: [0n, account],
          }),
          publicClient.readContract({
            address: resolver,
            abi: resolverAbi,
            functionName: "roles",
            args: [0n, VERIFIABLE_FACTORY],
          }),
        ]);
      return { address, text, data, rootBitmap, factoryBitmap };
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw lastError;
}

export async function signForName(params: {
  name: string;
  agent: PrivateKeyAccount;
  expiresAt: bigint;
}): Promise<Hex> {
  return signConsent(params.agent, {
    node: nodeOf(params.name),
    accountChainId: BigInt(ENS_CHAIN_ID),
    account: params.agent.address,
    expiresAt: params.expiresAt,
  });
}

export {
  ENS_CHAIN_ID,
  ETH_REGISTRAR,
  ETH_REGISTRY,
  MOCK_USDC,
  PERMISSIONED_RESOLVER_IMPL,
  UNIVERSAL_RESOLVER_V2,
  VERIFIABLE_FACTORY,
};
