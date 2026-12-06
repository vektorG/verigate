import "dotenv/config";
import { readFileSync } from "node:fs";
import { createWalletClient, http, parseAbi, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { namehash } from "viem/ens";
import {
  CHAIN_ID,
  PERMIT2,
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  V3_FACTORY,
  V3_FEE_TIERS,
  WETH,
} from "../src/config.js";
import { BETA_NAME, UNIVERSAL_RESOLVER_V2 } from "../src/ens/addresses.js";
import { recoverConsentSigner } from "../src/ens/consent.js";
import {
  buildMandate,
  signMandate,
} from "../src/core/mandate.js";
import { SpendLedger } from "../src/core/ledger.js";
import {
  UniswapApiClient,
  v3Hops,
  type QuoteRequest,
  type QuoteResponse,
  type SwapResponse,
} from "../src/uniswap/api.js";
import {
  divergenceBps,
  quoteExactInputSingle,
} from "../src/uniswap/quoter.js";
import {
  hardenCalldata,
  type FieldDiff,
} from "../src/uniswap/harden.js";
import {
  parseUniversalRouterCall,
} from "../src/uniswap/commands.js";
import {
  verifyUniswapSwap,
} from "../src/uniswap/verify.js";
import {
  encodeErc20Approve,
  encodePermit2Approve,
  assertPermit2ApprovalTransaction,
  PERMIT2_ABI,
  PERMIT2_MAX_UINT160,
} from "../src/uniswap/permit2.js";
import {
  executeSwap,
  simulateSwap,
  type SwapTransaction,
} from "../src/uniswap/execute.js";
import {
  encodeFallbackMulticall,
  verifyExactInputSingle,
  SWAP_ROUTER02,
} from "../src/uniswap/fallback.js";
import {
  agentAAccount,
  agentBAccount,
  loadState,
  ownerAccount,
  publicClient,
  resolverRead,
  saveJson,
  txRecord,
} from "./ens-common.js";

const CONTEXT_PATH = "data/task02-patch2b.json";
const EVIDENCE_PATH = "data/uniswap-evidence.json";
const AMOUNT_IN = 1_000_000n; // 1 USDC
const MAX_AMOUNT_IN = 5_000_000n; // 5 USDC
const SLIPPAGE_BPS = 50n;
const RPC_URL =
  process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";

const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
]);
const FACTORY_ABI = parseAbi([
  "function getPool(address,address,uint24) view returns (address)",
]);
const POOL_ABI = parseAbi([
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 observationIndex,uint16 observationCardinality,uint16 observationCardinalityNext,uint8 feeProtocol,bool unlocked)",
]);
const V3_EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? item.toString() : item,
    ),
  ) as unknown;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  if (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { toString?: unknown }).toString === "function"
  ) {
    const text = String(value);
    if (/^\d+$/.test(text)) return BigInt(text);
  }
  throw new Error(`cannot convert ${field} to bigint`);
}

function line(title: string): void {
  console.log(`\n=== ${title} ===`);
}

async function readPool(pool: Address) {
  const [liquidity, slot0] = await Promise.all([
    publicClient.readContract({
      address: pool,
      abi: POOL_ABI,
      functionName: "liquidity",
    }),
    publicClient.readContract({
      address: pool,
      abi: POOL_ABI,
      functionName: "slot0",
    }),
  ]);
  return {
    address: pool,
    liquidity: liquidity.toString(),
    sqrtPriceX96: slot0[0].toString(),
    tick: slot0[1],
    observationIndex: slot0[2],
    observationCardinality: slot0[3],
    observationCardinalityNext: slot0[4],
    feeProtocol: slot0[5],
    unlocked: slot0[6],
  };
}

async function sendAndRecord(
  wallet: ReturnType<typeof createWalletClient>,
  tx: { to: Address; data: Hex; value?: bigint },
  label: string,
) {
  const hash = await wallet.sendTransaction({
    account: agentAAccount,
    chain: sepolia,
    to: tx.to,
    data: tx.data,
    ...(tx.value !== undefined ? { value: tx.value } : {}),
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`${label} reverted: ${hash}`);
  }
  const record = txRecord(receipt);
  console.log(`${label}: ${record.hash}`);
  return record;
}

async function main(): Promise<void> {
  const nowUnix = BigInt(Math.floor(Date.now() / 1000));
  const wallet = createWalletClient({
    account: agentAAccount,
    chain: sepolia,
    transport: http(RPC_URL),
  });
  const context: Record<string, unknown> = {
    patch: "#2b",
    startedAt: new Date().toISOString(),
    chainId: CHAIN_ID,
  };

  line("ENS — resolve AGENT_B and verify consent");
  const state = loadState();
  if (state.resolverB === undefined) throw new Error("missing resolverB");
  const resolved = await publicClient.getEnsAddress({
    name: BETA_NAME,
    universalResolverAddress: UNIVERSAL_RESOLVER_V2,
  });
  if (resolved === null) throw new Error(`${BETA_NAME} did not resolve`);
  if (resolved.toLowerCase() !== agentBAccount.address.toLowerCase()) {
    throw new Error(`${BETA_NAME} resolved to ${resolved}`);
  }
  const accountsRaw = await resolverRead(
    state.resolverB,
    BETA_NAME,
    "data",
    `accounts[${CHAIN_ID}]`,
  );
  const proofRaw = await resolverRead(
    state.resolverB,
    BETA_NAME,
    "data",
    `accounts[${CHAIN_ID}][${agentBAccount.address.toLowerCase()}]`,
  );
  const proof = (await import("viem")).decodeAbiParameters(
    [{ type: "uint256" }, { type: "bytes" }],
    proofRaw as Hex,
  );
  const consentSigner = await recoverConsentSigner(
    {
      node: namehash(BETA_NAME),
      accountChainId: BigInt(CHAIN_ID),
      account: agentBAccount.address,
      expiresAt: proof[0],
    },
    proof[1],
  );
  if (consentSigner.toLowerCase() !== agentBAccount.address.toLowerCase()) {
    throw new Error(`consent signer ${consentSigner} != AGENT_B`);
  }
  const recipient = agentBAccount.address;
  console.log(`${BETA_NAME} -> ${recipient}; consent valid until ${proof[0]}`);
  context.ens = {
    name: BETA_NAME,
    resolved: recipient,
    accountsRecord: accountsRaw,
    consentExpiresAt: proof[0].toString(),
    consentSigner,
  };

  line("Factory.getPool — fee 100 and fee 3000");
  const factoryPools: Record<string, unknown> = {};
  for (const fee of V3_FEE_TIERS) {
    const pool = await publicClient.readContract({
      address: V3_FACTORY,
      abi: FACTORY_ABI,
      functionName: "getPool",
      args: [USDC, WETH, fee],
    });
    if (pool === "0x0000000000000000000000000000000000000000") {
      throw new Error(`Factory.getPool returned zero for fee ${fee}`);
    }
    const stateBefore = await readPool(pool);
    factoryPools[String(fee)] = stateBefore;
    console.log(`fee ${fee}: ${pool} liquidity ${stateBefore.liquidity}`);
  }
  context.factory = { address: V3_FACTORY, pools: factoryPools };

  line("Fresh /v1/quote + QuoterV2 (route fee, not a constant)");
  const apiKey = process.env.UNISWAP_API_KEY;
  if (apiKey === undefined || apiKey.trim() === "") {
    throw new Error("UNISWAP_API_KEY is not set");
  }
  const api = new UniswapApiClient({ apiKey, minIntervalMs: 1000 / 6 });
  const quoteRequest: QuoteRequest = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    tokenInChainId: CHAIN_ID,
    tokenOutChainId: CHAIN_ID,
    type: "EXACT_INPUT",
    amount: AMOUNT_IN.toString(),
    swapper: agentAAccount.address,
    recipient,
    slippageTolerance: 0.5,
    routingPreference: "BEST_PRICE",
    protocols: ["V3"],
    permitAmount: "EXACT",
    urgency: "NORMAL",
    generatePermitAsTransaction: true,
  };
  const quoteResponse: QuoteResponse = await api.quote(quoteRequest);
  const hops = v3Hops(quoteResponse.quote);
  const routeFee = hops[0]?.fee;
  if (routeFee === undefined) throw new Error("quote has no V3 hop");
  if (!V3_FEE_TIERS.includes(routeFee as 100 | 3000)) {
    throw new Error(`route fee ${routeFee} outside [100,3000]`);
  }
  const quoter = await quoteExactInputSingle(publicClient, {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: AMOUNT_IN,
    fee: routeFee,
  });
  const apiAmountOut = BigInt(quoteResponse.quote.output.amount);
  const divergence = divergenceBps(apiAmountOut, quoter.amountOut);
  if (divergence > SLIPPAGE_BPS) {
    throw new Error(
      `quote divergence ${divergence} bps > ${SLIPPAGE_BPS} bps`,
    );
  }
  const minAmountOut = (quoter.amountOut * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  console.log(
    `API ${apiAmountOut} vs QuoterV2(${routeFee}) ${quoter.amountOut}; divergence ${divergence} bps; minOut ${minAmountOut}`,
  );
  context.quote = {
    request: quoteRequest,
    response: quoteResponse,
    routeFee,
    quoter: {
      fee: quoter.poolFee,
      amountOut: quoter.amountOut.toString(),
      sqrtPriceX96After: quoter.sqrtPriceX96After.toString(),
      initializedTicksCrossed: quoter.initializedTicksCrossed,
      gasEstimate: quoter.gasEstimate.toString(),
    },
    apiAmountOut: apiAmountOut.toString(),
    divergenceBps: divergence.toString(),
    toleranceBps: SLIPPAGE_BPS.toString(),
    minAmountOut: minAmountOut.toString(),
  };

  line("Fresh /v1/swap — RAW payload (CATCH stage)");
  const swapResponse: SwapResponse = await api.swap({
    quote: quoteResponse.quote,
    refreshGasPrice: true,
    simulateTransaction: false,
    safetyMode: "SAFE",
  });
  const rawCalldata = swapResponse.swap.data as Hex;
  const rawParsed = parseUniversalRouterCall(rawCalldata);
  const rawV3 = rawParsed.commands.find(
    (command) => command.name === "V3_SWAP_EXACT_IN",
  );
  if (rawV3 === undefined) throw new Error("raw swap has no V3 command");
  const rawAmountIn = toBigInt(rawV3.params.get("amountIn"), "amountIn");
  const rawAmountOutMin = toBigInt(
    rawV3.params.get("amountOutMin"),
    "amountOutMin",
  );
  const rawFloors = rawV3.params.get("minHopPriceX36") as unknown[] | undefined;
  const rawPath = rawV3.params.get("path") as {
    tokenIn: Address;
    tokenOut: Address;
    fee: number;
  }[];
  const rawRecipient = rawV3.params.get("recipient") as Address;
  console.log(
    `raw amountIn ${rawAmountIn}, amountOutMin ${rawAmountOutMin}, floors ${JSON.stringify(rawFloors)}, deadline ${rawParsed.deadline}`,
  );

  line("Fresh mandate (deadline = now + 1800)");
  const mandateNow = BigInt(Math.floor(Date.now() / 1000));
  const mandate = buildMandate({
    owner: ownerAccount.address,
    agent: agentAAccount.address,
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    maxAmountIn: MAX_AMOUNT_IN,
    minAmountOut,
    allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
    recipient,
    deadline: mandateNow + 1800n,
    nonce: mandateNow,
  });
  const signature = await signMandate(ownerAccount, mandate);
  if (rawAmountOutMin < mandate.minAmountOut) {
    throw new Error(
      `raw amountOutMin ${rawAmountOutMin} < mandate minAmountOut ${mandate.minAmountOut}`,
    );
  }
  console.log(
    `mandate minOut ${mandate.minAmountOut}, deadline ${mandate.deadline}, maxIn ${mandate.maxAmountIn}`,
  );
  context.mandate = { mandate, signature, domain: "MandateFleet/1/11155111" };

  line("R3 CATCH — raw payload must be BLOCKED");
  const rawVerification = await verifyUniswapSwap({
    mandate,
    signature,
    agent: agentAAccount.address,
    intent: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: rawAmountIn,
      minAmountOut: mandate.minAmountOut,
      recipient,
      router: UNIVERSAL_ROUTER_2_1_2 as Address,
      deadline: mandate.deadline,
    },
    apiQuote: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: rawAmountIn,
      amountOut: apiAmountOut,
      source: "uniswap-api",
    },
    onchainQuote: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: rawAmountIn,
      amountOut: quoter.amountOut,
      source: "quoter-v2",
    },
    swap: {
      to: swapResponse.swap.to as Address,
      data: rawCalldata,
      value: BigInt(swapResponse.swap.value),
      chainId: swapResponse.swap.chainId,
    },
    now: mandateNow,
  });
  if (rawVerification.ok) {
    throw new Error("raw API payload unexpectedly passed R3");
  }
  if (rawVerification.code !== "SLIPPAGE_FIELD_MISSING") {
    throw new Error(
      `raw API payload blocked with ${rawVerification.code}, expected SLIPPAGE_FIELD_MISSING`,
    );
  }
  console.log(`raw verdict: ${rawVerification.code} (as expected, not broadcast)`);

  line("R3 HARDEN — rebuild with exact per-hop floors");
  const hardened = await hardenCalldata(rawCalldata, { mandate });
  if (!hardened.ok) {
    throw new Error(`hardening failed: ${hardened.code}: ${hardened.details}`);
  }
  console.log(
    `hardened floors ${hardened.floors.map(String).join(",")}; changed fields ${JSON.stringify(hardened.changedFields)}`,
  );
  context.hardening = {
    rawCalldata,
    rawVerdict: rawVerification,
    hardenedCalldata: hardened.calldata,
    floors: hardened.floors.map(String),
    hopCount: hardened.hopCount,
    amountOutMin: hardened.amountOutMin.toString(),
    changedFields: hardened.changedFields satisfies FieldDiff[],
    rawDecoded: {
      amountIn: rawAmountIn.toString(),
      amountOutMin: rawAmountOutMin.toString(),
      recipient: rawRecipient,
      path: rawPath,
      floors: (rawFloors ?? []).map((floor) => String(floor)),
      deadline: rawParsed.deadline.toString(),
      commandTypes: rawParsed.commandTypes,
    },
  };

  line("Verify HARDENED payload");
  const hardenedVerification = await verifyUniswapSwap({
    mandate,
    signature,
    agent: agentAAccount.address,
    intent: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: rawAmountIn,
      minAmountOut: mandate.minAmountOut,
      recipient,
      router: UNIVERSAL_ROUTER_2_1_2 as Address,
      deadline: mandate.deadline,
    },
    apiQuote: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: rawAmountIn,
      amountOut: apiAmountOut,
      source: "uniswap-api",
    },
    onchainQuote: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: rawAmountIn,
      amountOut: quoter.amountOut,
      source: "quoter-v2",
    },
    swap: {
      to: UNIVERSAL_ROUTER_2_1_2 as Address,
      data: hardened.calldata,
      value: 0n,
      chainId: CHAIN_ID,
    },
    now: mandateNow,
  });
  if (!hardenedVerification.ok) {
    throw new Error(
      `hardened verifier failed: ${hardenedVerification.code}: ${hardenedVerification.details}`,
    );
  }
  console.log("hardened verdict: ok");
  context.hardenedVerification = hardenedVerification;

  line("B1 — Permit2 approvals");
  const approvals: Record<string, unknown> = {};
  const usdcAllowance = await publicClient.readContract({
    address: USDC,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [agentAAccount.address, PERMIT2],
  });
  if (usdcAllowance < rawAmountIn) {
    approvals.erc20Approve = await sendAndRecord(
      wallet,
      {
        to: USDC as Address,
        data: encodeErc20Approve(PERMIT2 as Address, PERMIT2_MAX_UINT160),
      },
      "USDC.approve(Permit2, max)",
    );
  } else {
    approvals.erc20Approve = { skipped: true, allowance: usdcAllowance.toString() };
  }

  const permit2Allowance = await publicClient.readContract({
    address: PERMIT2,
    abi: PERMIT2_ABI,
    functionName: "allowance",
    args: [agentAAccount.address, USDC, UNIVERSAL_ROUTER_2_1_2],
  });
  const nowForApproval = BigInt(Math.floor(Date.now() / 1000));
  if (
    permit2Allowance[0] < rawAmountIn ||
    BigInt(permit2Allowance[1]) <= nowForApproval
  ) {
    const permitTx = quoteResponse.permitTransaction;
    if (permitTx !== null && permitTx !== undefined) {
      assertPermit2ApprovalTransaction({
        to: permitTx.to as Address,
        data: permitTx.data as Hex,
        expectedToken: USDC as Address,
        expectedSpender: UNIVERSAL_ROUTER_2_1_2 as Address,
      });
      approvals.permit2Approve = await sendAndRecord(
        wallet,
        {
          to: permitTx.to as Address,
          data: permitTx.data as Hex,
          value: BigInt(permitTx.value),
        },
        "Permit2.approve (API permitTransaction)",
      );
    } else {
      approvals.permit2Approve = await sendAndRecord(
        wallet,
        {
          to: PERMIT2 as Address,
          data: encodePermit2Approve({
            token: USDC as Address,
            spender: UNIVERSAL_ROUTER_2_1_2 as Address,
            amount: rawAmountIn,
            expiration: nowForApproval + 3600n,
          }),
        },
        "Permit2.approve (local)",
      );
    }
  } else {
    approvals.permit2Approve = {
      skipped: true,
      amount: permit2Allowance[0].toString(),
      expiration: permit2Allowance[1].toString(),
    };
  }
  context.approvals = approvals;
  console.log("approvals complete");

  line("B2 — eth_call RAW API payload (expect success, never broadcast)");
  const rawSimulation = await simulateSwap(
    publicClient,
    {
      to: swapResponse.swap.to as Address,
      data: rawCalldata,
      value: BigInt(swapResponse.swap.value),
      chainId: swapResponse.swap.chainId,
    },
    agentAAccount,
  );
  console.log(
    `raw eth_call: ${rawSimulation.ok ? "success" : `FAIL: ${rawSimulation.error}`}`,
  );
  if (!rawSimulation.ok) {
    throw new Error(`raw eth_call failed: ${rawSimulation.error}`);
  }
  context.simulations = { raw: rawSimulation };

  line("B3 — eth_call HARDENED payload (expect success)");
  const hardenedTx: SwapTransaction = {
    to: UNIVERSAL_ROUTER_2_1_2 as Address,
    data: hardened.calldata,
    value: 0n,
    chainId: CHAIN_ID,
  };
  const hardenedSimulation = await simulateSwap(
    publicClient,
    hardenedTx,
    agentAAccount,
  );
  console.log(
    `hardened eth_call: ${hardenedSimulation.ok ? "success" : `FAIL: ${hardenedSimulation.error}`}`,
  );
  (context.simulations as Record<string, unknown>).hardened = hardenedSimulation;
  if (!hardenedSimulation.ok) {
    throw new Error(
      `hardened eth_call failed, fallback required: ${hardenedSimulation.error}`,
    );
  }

  line("B4 — broadcast HARDENED payload only");
  const agentBWalletBefore = await publicClient.readContract({
    address: WETH,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [recipient],
  });
  const routePool = factoryPools[String(routeFee)] as { address: Address };
  const poolBefore = await readPool(routePool.address);
  const ledger = new SpendLedger();
  const spentBefore = ledger.getSpentToday();

  const execution = await executeSwap(
    wallet,
    publicClient,
    hardenedTx,
    agentAAccount,
  );
  const agentBWalletAfter = await publicClient.readContract({
    address: WETH,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [recipient],
  });
  const poolAfter = await readPool(routePool.address);
  const received = agentBWalletAfter - agentBWalletBefore;
  if (received < mandate.minAmountOut) {
    throw new Error(
      `AGENT_B WETH delta ${received} < mandate minAmountOut ${mandate.minAmountOut}`,
    );
  }
  const spentAfter = ledger.addSpend(rawAmountIn);
  const broadcast = {
    hash: execution.hash,
    block: execution.receipt.blockNumber.toString(),
    status: execution.receipt.status,
    gasUsed: execution.receipt.gasUsed.toString(),
    effectiveGasPrice: execution.receipt.effectiveGasPrice.toString(),
    explorer: `https://sepolia.etherscan.io/tx/${execution.hash}`,
    agentBWethBefore: agentBWalletBefore.toString(),
    agentBWethAfter: agentBWalletAfter.toString(),
    agentBWethDelta: received.toString(),
    minAmountOut: mandate.minAmountOut.toString(),
    poolBefore,
    poolAfter,
    ledger: {
      path: ledger.path,
      spentBefore: spentBefore.toString(),
      added: rawAmountIn.toString(),
      spentAfter: spentAfter.toString(),
    },
  };
  context.broadcast = broadcast;
  console.log(`broadcast: ${broadcast.hash}`);
  console.log(`AGENT_B WETH delta: ${received} (min ${mandate.minAmountOut})`);
  console.log(`ledger: ${spentBefore} + ${rawAmountIn} = ${spentAfter}`);

  line("B6 — fallback (not used if hardened path succeeded)");
  context.fallback = {
    used: false,
    reason: "hardened eth_call and broadcast succeeded",
    swapRouter02: SWAP_ROUTER02,
    allowed: verifyExactInputSingle(
      {
        tokenIn: USDC as Address,
        tokenOut: WETH as Address,
        fee: 3000,
        recipient,
        amountIn: rawAmountIn,
        amountOutMinimum: mandate.minAmountOut,
        sqrtPriceLimitX96: 0n,
      },
      { mandate, deadline: mandate.deadline, now: BigInt(Math.floor(Date.now() / 1000)) },
    ),
  };

  line("Write evidence");
  context.finishedAt = new Date().toISOString();
  context.status = "ok";
  saveJson(CONTEXT_PATH, jsonSafe(context));
  const evidence = JSON.parse(
    readFileSync(EVIDENCE_PATH, "utf8"),
  ) as Record<string, unknown>;
  evidence.patch2b = jsonSafe(context);
  saveJson(EVIDENCE_PATH, evidence);
  console.log(`context: ${CONTEXT_PATH}`);
  console.log(`evidence: ${EVIDENCE_PATH}`);

  // Sanity: keep the leftover reference imports used.
  void encodeFallbackMulticall;
  void FACTORY_ABI;
  void V3_EXECUTE_ABI;
  void nowUnix;
}

main().catch((error: unknown) => {
  console.error(
    `\nStage B failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
