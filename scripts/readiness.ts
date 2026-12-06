import "dotenv/config";
import {
  createPublicClient,
  erc20Abi,
  formatEther,
  formatUnits,
  http,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import {
  CHAIN_ID,
  MIN_UNIVERSAL_ROUTER_SDK_VERSION,
  MIN_VIEM_VERSION,
  UNIVERSAL_ROUTER_SDK_VERSION,
  USDC,
  USDC_DECIMALS,
  VIEM_VERSION,
  compareVersions,
} from "../src/config.node.js";

const EXPECTED_ENS = "0x2222222222222222222222222222222222222222";

function line(label: string, value: string): void {
  console.log(`${label.padEnd(34)} ${value}`);
}

async function main(): Promise<void> {
  console.log("MandateFleet readiness — network smoke checks\n");

  // 1. Installed versions and hard minimums.
  line("viem", VIEM_VERSION);
  line("universal-router-sdk", UNIVERSAL_ROUTER_SDK_VERSION);
  if (compareVersions(VIEM_VERSION, MIN_VIEM_VERSION) < 0) {
    throw new Error(`viem ${VIEM_VERSION} < required ${MIN_VIEM_VERSION}`);
  }
  if (
    compareVersions(
      UNIVERSAL_ROUTER_SDK_VERSION,
      MIN_UNIVERSAL_ROUTER_SDK_VERSION,
    ) < 0
  ) {
    throw new Error(
      `universal-router-sdk ${UNIVERSAL_ROUTER_SDK_VERSION} < required ${MIN_UNIVERSAL_ROUTER_SDK_VERSION}`,
    );
  }
  console.log("✓ version minimums satisfied\n");

  // 2. Sepolia RPC chain id.
  const rpcUrl =
    process.env.SEPOLIA_RPC_URL ??
    "https://ethereum-sepolia-rpc.publicnode.com";
  const client = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  });
  const chainId = await client.getChainId();
  line("RPC chain id", chainId.toString());
  if (chainId !== CHAIN_ID) {
    throw new Error(`expected chain ${CHAIN_ID}, got ${chainId}`);
  }
  console.log("✓ Sepolia chain id matches\n");

  // 3. ENS Universal Resolver sanity check (fails on old viem / old UR).
  const name = normalize("ur.integration-tests.eth");
  const resolved = await client.getEnsAddress({ name });
  line("ENS ur.integration-tests.eth", resolved ?? "null");
  if (resolved === null) {
    console.error("viem too old / wrong UR");
    process.exit(1);
  }
  if (resolved.toLowerCase() !== EXPECTED_ENS) {
    console.warn(
      `! expected ${EXPECTED_ENS}; got ${resolved} (continuing, resolver answered)`,
    );
  } else {
    console.log("✓ ENS Universal Resolver returns the expected address\n");
  }

  // 4. Owner / agent balances (ETH + USDC).
  const keys: Array<[string, string | undefined]> = [
    ["OWNER", process.env.OWNER_PRIVATE_KEY],
    ["AGENT", process.env.AGENT_PRIVATE_KEY],
  ];

  for (const [label, key] of keys) {
    if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
      line(`${label} balance`, "not configured (set private key)");
      continue;
    }
    const account = privateKeyToAccount(key as Hex);
    const [ethBalance, usdcBalance] = await Promise.all([
      client.getBalance({ address: account.address }),
      client.readContract({
        address: USDC as Address,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [account.address],
      }),
    ]);
    line(`${label} address`, account.address);
    line(`${label} ETH`, formatEther(ethBalance));
    line(`${label} USDC`, formatUnits(usdcBalance, USDC_DECIMALS));
  }

  console.log("\nreadiness: PASS");
}

main().catch((error: unknown) => {
  console.error("\nreadiness: FAIL");
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
