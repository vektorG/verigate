import "dotenv/config";
import { createRequire } from "node:module";
import {
  decodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { namehash } from "viem/ens";
import {
  CHAIN_ID,
  DEFAULT_QUOTE_TOLERANCE_BPS,
  PERMIT2,
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  USDC_DECIMALS,
  V3_FEE_WETH_USDC,
  WETH,
  WETH_DECIMALS,
} from "../src/config.js";
import {
  BETA_NAME,
  UNIVERSAL_RESOLVER_V2,
} from "../src/ens/addresses.js";
import { recoverConsentSigner } from "../src/ens/consent.js";
import { buildMandate, mandateDomain, MANDATE_TYPES, signMandate } from "../src/core/mandate.js";
import { decodeCalldata } from "../src/core/calldata.js";
import {
  UniswapApiClient,
  type QuoteRequest,
  type QuoteResponse,
  type SwapResponse,
  v3Hops,
} from "../src/uniswap/api.js";
import {
  divergenceBps,
  quoteExactInputSingle,
} from "../src/uniswap/quoter.js";
import {
  checkCommands,
  parseUniversalRouterCall,
} from "../src/uniswap/commands.js";
import {
  summarizeParsedCall,
  verifyUniswapSwap,
  type DecodedSwapSummary,
} from "../src/uniswap/verify.js";
import type { Quote } from "../src/types.js";
import {
  agentAAccount,
  agentBAccount,
  loadState,
  ownerAccount,
  publicClient,
  resolverRead,
  saveJson,
  sendTx,
  txRecord,
} from "./ens-common.js";

/**
 * TASK #2 Stage A — read-only. No Permit2 approval and no swap are broadcast.
 *
 * A2 transfers 20 USDC OWNER -> AGENT_A (the one state-changing action required
 * by Stage A). Everything else is a quote, an eth_call, or an offline
 * verification of API calldata.
 */

const require = createRequire(import.meta.url);
const sdk = require("@uniswap/universal-router-sdk") as typeof import("@uniswap/universal-router-sdk");

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const EVIDENCE_PATH = "data/uniswap-evidence.json";
const MANDATE_PATH = "data/task02-mandate.json";
const PROBE_AMOUNT = 1_000_000n; // 1 USDC
const MANDATE_MAX_IN = 5_000_000n; // 5 USDC
const STAGE_A_FUNDING = 20_000_000n; // 20 USDC
const MIN_ETH = 40_000_000_000_000_000n; // 0.04 ETH

const ERC20_TRANSFER_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? item.toString() : item,
    ),
  ) as unknown;
}

async function usdcBalance(address: Address): Promise<bigint> {
  return publicClient.readContract({
    address: USDC,
    abi: ERC20_TRANSFER_ABI,
    functionName: "balanceOf",
    args: [address],
  });
}

async function ethBalance(address: Address): Promise<bigint> {
  return publicClient.getBalance({ address });
}

async function usdcBalanceSettled(
  address: Address,
  minimum = 0n,
): Promise<bigint> {
  let last = 0n;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    last = await usdcBalance(address);
    if (last >= minimum) return last;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return last;
}

function floorFor(amountIn: bigint, minAmountOut: bigint): bigint {
  const oneX36 = 10n ** 36n;
  return (minAmountOut * oneX36 + amountIn - 1n) / amountIn;
}

function buildControlCalldata(input: {
  recipient: Address;
  amountIn: bigint;
  amountOutMin: bigint;
  deadline: bigint;
}): Hex {
  const path =
    `0x${USDC.slice(2)}${V3_FEE_WETH_USDC.toString(16).padStart(6, "0")}${WETH.slice(2)}` as Hex;
  const planner = new sdk.RoutePlanner();
  planner.addCommand(
    sdk.CommandType.V3_SWAP_EXACT_IN,
    [
      input.recipient,
      input.amountIn,
      input.amountOutMin,
      path,
      true,
      [floorFor(input.amountIn, input.amountOutMin)],
    ],
    false,
    sdk.UniversalRouterVersion.V2_1_2,
  );
  planner.addCommand(
    sdk.CommandType.SWEEP,
    [WETH as Address, input.recipient, 0n],
    false,
    sdk.UniversalRouterVersion.V2_1_2,
  );
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [planner.commands as Hex, planner.inputs as Hex[], input.deadline],
  });
}

function line(title: string): void {
  console.log(`\n=== ${title} ===`);
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const evidence: Record<string, unknown> = {
    task: "TASK-02",
    stage: "A",
    startedAt,
    chainId: CHAIN_ID,
    broadcast: {
      permit2Approval: false,
      swap: false,
      note: "Stage A is read-only; A2 funding is the only state-changing action.",
    },
  };

  line("STEP 0 — schema discovery");
  evidence.step0 = {
    openapi: {
      url: "https://trade-api.gateway.uniswap.org/v1/api.json",
      retrievedAt: "2026-12-03",
    },
    docs: [
      {
        url: "https://developers.uniswap.org/docs/trading/swapping-api/start-building/integration-guide",
        retrievedAt: "2026-12-03",
      },
      {
        url: "https://developers.uniswap.org/docs/trading/swapping-api/concepts/permit2",
        retrievedAt: "2026-12-03",
      },
      {
        url: "https://developers.uniswap.org/docs/api-reference/create_swap_transaction",
        retrievedAt: "2026-12-03",
      },
    ],
    status: "complete",
  };
  console.log("schema discovery documented in specs/DECISIONS.md");

  line("A2 — fund AGENT_A with 20 USDC");
  const agentUsdcBefore = await usdcBalance(agentAAccount.address);
  let fundingTx: ReturnType<typeof txRecord> | null = null;
  const knownFundingTx = process.env.TASK02_FUNDING_TX;
  const preexistingFunding =
    agentUsdcBefore >= STAGE_A_FUNDING &&
    knownFundingTx !== undefined &&
    /^0x[0-9a-fA-F]{64}$/.test(knownFundingTx);
  if (preexistingFunding) {
    // A previous Stage A run already funded AGENT_A. Re-read the supplied tx
    // receipt so the evidence artifact still records the real hash.
    const receipt = await publicClient.getTransactionReceipt({
      hash: knownFundingTx as Hex,
    });
    fundingTx = txRecord(receipt);
    console.log(
      `recorded existing 20 USDC funding tx: ${fundingTx.hash}`,
    );
  } else if (agentUsdcBefore < STAGE_A_FUNDING) {
    const amount = STAGE_A_FUNDING - agentUsdcBefore;
    const sent = await sendTx({
      account: ownerAccount,
      address: USDC,
      abi: ERC20_TRANSFER_ABI,
      functionName: "transfer",
      args: [agentAAccount.address, amount],
    });
    fundingTx = txRecord(sent.receipt);
    console.log(
      `transferred ${formatUnits(amount, USDC_DECIMALS)} USDC to AGENT_A: ${fundingTx.hash}`,
    );
  } else {
    console.log("AGENT_A already holds at least 20 USDC; no transfer needed");
  }
  const agentUsdcAfter = await usdcBalanceSettled(
    agentAAccount.address,
    STAGE_A_FUNDING,
  );
  const agentEth = await ethBalance(agentAAccount.address);
  evidence.funding = {
    agentA: agentAAccount.address,
    targetUsdc: STAGE_A_FUNDING.toString(),
    balanceBefore: (
      preexistingFunding ? agentUsdcBefore - STAGE_A_FUNDING : agentUsdcBefore
    ).toString(),
    balanceAfter: agentUsdcAfter.toString(),
    transfer: fundingTx,
    recordedFromPriorRun: preexistingFunding,
    ethBalance: agentEth.toString(),
    ethAtLeast004: agentEth >= MIN_ETH,
  };
  if (agentEth < MIN_ETH) {
    throw new Error(
      `AGENT_A ETH balance ${formatUnits(agentEth, 18)} is below 0.04`,
    );
  }
  console.log(
    `AGENT_A: ${formatUnits(agentUsdcAfter, USDC_DECIMALS)} USDC, ${formatUnits(agentEth, 18)} ETH`,
  );

  line("A3 — resolve mfleet-beta.eth and verify ENSIP-28 consent");
  const state = loadState();
  const resolverB = state.resolverB;
  if (resolverB === undefined) throw new Error("missing resolverB in ENS state");
  const resolved = await publicClient.getEnsAddress({
    name: BETA_NAME,
    universalResolverAddress: UNIVERSAL_RESOLVER_V2,
  });
  if (resolved === null) throw new Error(`${BETA_NAME} did not resolve`);
  if (resolved.toLowerCase() !== agentBAccount.address.toLowerCase()) {
    throw new Error(
      `${BETA_NAME} resolved to ${resolved}, expected AGENT_B ${agentBAccount.address}`,
    );
  }

  const accountsRaw = await resolverRead(
    resolverB,
    BETA_NAME,
    "data",
    `accounts[${CHAIN_ID}]`,
  );
  const [accountsAddress] = decodeAbiParameters(
    [{ type: "address" }],
    accountsRaw as Hex,
  );
  if (accountsAddress.toLowerCase() !== agentBAccount.address.toLowerCase()) {
    throw new Error(
      `accounts[${CHAIN_ID}] ${accountsAddress} != AGENT_B ${agentBAccount.address}`,
    );
  }

  const proofRaw = await resolverRead(
    resolverB,
    BETA_NAME,
    "data",
    `accounts[${CHAIN_ID}][${agentBAccount.address.toLowerCase()}]`,
  );
  const [consentExpiresAt, consentSignature] = decodeAbiParameters(
    [{ type: "uint256" }, { type: "bytes" }],
    proofRaw as Hex,
  );
  const node = namehash(BETA_NAME);
  const consentSigner = await recoverConsentSigner(
    {
      node,
      accountChainId: BigInt(CHAIN_ID),
      account: agentBAccount.address,
      expiresAt: consentExpiresAt,
    },
    consentSignature,
  );
  if (consentSigner.toLowerCase() !== agentBAccount.address.toLowerCase()) {
    throw new Error(
      `consent signer ${consentSigner} != AGENT_B ${agentBAccount.address}`,
    );
  }
  const nowUnix = BigInt(Math.floor(Date.now() / 1000));
  if (consentExpiresAt <= nowUnix) {
    throw new Error(`ENSIP-28 consent expired at ${consentExpiresAt}`);
  }
  evidence.ens = {
    name: BETA_NAME,
    resolver: resolverB,
    resolvedAddress: resolved,
    accountsRecord: accountsAddress,
    consent: {
      node,
      accountChainId: CHAIN_ID,
      account: agentBAccount.address,
      expiresAt: consentExpiresAt.toString(),
      signature: consentSignature,
      recoveredSigner: consentSigner,
      valid: true,
    },
  };
  console.log(`${BETA_NAME} -> ${resolved} (consent valid until ${consentExpiresAt})`);

  line("A5 — live /v1/quote (1 USDC -> WETH, V3, BEST_PRICE)");
  const apiKey = process.env.UNISWAP_API_KEY;
  if (apiKey === undefined || apiKey.trim() === "") {
    throw new Error("UNISWAP_API_KEY is not set");
  }
  const api = new UniswapApiClient({
    apiKey,
    fetchImpl: fetch,
    minIntervalMs: 1000 / 6,
  });
  const quoteRequest: QuoteRequest = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    tokenInChainId: CHAIN_ID,
    tokenOutChainId: CHAIN_ID,
    type: "EXACT_INPUT",
    amount: PROBE_AMOUNT.toString(),
    swapper: agentAAccount.address,
    recipient: agentBAccount.address,
    slippageTolerance: 0.5,
    routingPreference: "BEST_PRICE",
    protocols: ["V3"],
    permitAmount: "EXACT",
    urgency: "NORMAL",
    generatePermitAsTransaction: true,
  };
  const quoteResponse: QuoteResponse = await api.quote(quoteRequest);
  const hops = v3Hops(quoteResponse.quote);
  const apiAmountOut = BigInt(quoteResponse.quote.output.amount);
  const routeFee = hops[0]?.fee;
  if (routeFee === undefined) throw new Error("quote has no V3 hop");
  console.log(
    `API amountOut ${apiAmountOut} (${formatUnits(apiAmountOut, WETH_DECIMALS)} WETH), fee ${routeFee}`,
  );

  line("A6 — QuoterV2 eth_call");
  const quoterApiFee = await quoteExactInputSingle(publicClient, {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: PROBE_AMOUNT,
    fee: routeFee,
  });
  const quoter3000 = await quoteExactInputSingle(publicClient, {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: PROBE_AMOUNT,
    fee: V3_FEE_WETH_USDC,
  });
  console.log(
    `QuoterV2 fee ${routeFee}: ${quoterApiFee.amountOut} (${formatUnits(quoterApiFee.amountOut, WETH_DECIMALS)} WETH)`,
  );
  console.log(
    `QuoterV2 fee ${V3_FEE_WETH_USDC}: ${quoter3000.amountOut} (${formatUnits(quoter3000.amountOut, WETH_DECIMALS)} WETH)`,
  );

  line("A7 — quote divergence");
  const divergence = divergenceBps(apiAmountOut, quoterApiFee.amountOut);
  if (divergence > BigInt(DEFAULT_QUOTE_TOLERANCE_BPS)) {
    throw new Error(
      `API vs QuoterV2 divergence ${divergence} bps > ${DEFAULT_QUOTE_TOLERANCE_BPS} bps`,
    );
  }
  console.log(
    `divergence ${divergence} bps (tolerance ${DEFAULT_QUOTE_TOLERANCE_BPS} bps)`,
  );
  evidence.quote = {
    request: quoteRequest,
    response: quoteResponse,
    apiAmountOut: apiAmountOut.toString(),
    routeFee,
    quoter: {
      fee: quoterApiFee.poolFee,
      amountOut: quoterApiFee.amountOut.toString(),
      sqrtPriceX96After: quoterApiFee.sqrtPriceX96After.toString(),
      initializedTicksCrossed: quoterApiFee.initializedTicksCrossed,
      gasEstimate: quoterApiFee.gasEstimate.toString(),
    },
    quoter3000: {
      fee: quoter3000.poolFee,
      amountOut: quoter3000.amountOut.toString(),
      sqrtPriceX96After: quoter3000.sqrtPriceX96After.toString(),
      initializedTicksCrossed: quoter3000.initializedTicksCrossed,
      gasEstimate: quoter3000.gasEstimate.toString(),
    },
    divergenceBps: divergence.toString(),
    toleranceBps: DEFAULT_QUOTE_TOLERANCE_BPS,
    withinTolerance: divergence <= BigInt(DEFAULT_QUOTE_TOLERANCE_BPS),
  };

  line("A4 — build and sign mandate");
  const minAmountOut = (quoterApiFee.amountOut * 9950n) / 10_000n;
  const mandate = buildMandate({
    owner: ownerAccount.address,
    agent: agentAAccount.address,
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    maxAmountIn: MANDATE_MAX_IN,
    minAmountOut,
    allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
    recipient: agentBAccount.address,
    // The API builds its own 30-minute deadline at swap-build time, a few
    // seconds after this signature. Keep 5 minutes of clock-skew headroom so
    // R7 (`execute deadline <= mandate deadline`) is not lost to build latency.
    deadline: nowUnix + 1800n + 300n,
    nonce: nowUnix,
  });
  const signature = await signMandate(ownerAccount, mandate);
  const mandateRecord = {
    domain: mandateDomain(),
    types: MANDATE_TYPES,
    primaryType: "Mandate",
    mandate,
    signature,
    minAmountOutDerivation: {
      quoterAmountOut: quoterApiFee.amountOut.toString(),
      feeBps: 50,
      formula: "floor(quoterAmountOut * 9950 / 10000)",
      minAmountOut: minAmountOut.toString(),
    },
  };
  saveJson(MANDATE_PATH, jsonSafe(mandateRecord));
  evidence.mandate = mandateRecord;
  console.log(
    `signed mandate: maxIn ${mandate.maxAmountIn}, minOut ${mandate.minAmountOut}, deadline ${mandate.deadline}`,
  );

  line("A8 — /v1/swap calldata, decode, verify (NO broadcast)");
  const swapDeadline = mandate.deadline - 60n;
  const swapRequest = {
    quote: quoteResponse.quote,
    refreshGasPrice: true,
    simulateTransaction: false,
    safetyMode: "SAFE" as const,
    deadline: Number(swapDeadline),
  };
  const swapResponse: SwapResponse = await api.swap(swapRequest);
  const swapData = swapResponse.swap.data as Hex;

  const parsed = parseUniversalRouterCall(swapData);
  const commandVerdict = checkCommands(
    parsed,
    mandate.recipient,
    mandate.allowedRouter,
    agentAAccount.address,
  );
  const decodedSummary: DecodedSwapSummary = summarizeParsedCall(
    parsed,
    commandVerdict.recipients.map((item) => ({
      command: item.command,
      resolved: item.resolved,
    })),
  );
  const effectiveRecipient = commandVerdict.ok
    ? commandVerdict.effectiveFinalRecipient
    : decodedSummary.effectiveFinalRecipient;
  const strictDecode = decodeCalldata(swapData);

  const apiQuote: Quote = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: PROBE_AMOUNT,
    amountOut: apiAmountOut,
    source: "uniswap-api",
  };
  const onchainQuote: Quote = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: PROBE_AMOUNT,
    amountOut: quoterApiFee.amountOut,
    source: "quoter-v2",
  };
  const intent = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn: PROBE_AMOUNT,
    minAmountOut,
    recipient: agentBAccount.address,
    router: UNIVERSAL_ROUTER_2_1_2 as Address,
    deadline: mandate.deadline,
  };
  const verified = await verifyUniswapSwap({
    intent,
    mandate,
    signature,
    agent: agentAAccount.address,
    apiQuote,
    onchainQuote,
    swap: {
      to: swapResponse.swap.to as Address,
      ...(swapResponse.swap.from !== undefined
        ? { from: swapResponse.swap.from as Address }
        : {}),
      data: swapData,
      value: BigInt(swapResponse.swap.value),
      chainId: swapResponse.swap.chainId,
    },
    now: nowUnix,
  });

  // Control: a locally built, fully compliant UR 2.1.2 payload using the
  // allowlisted 3000 fee tier and explicit per-hop floors. This is NOT the API
  // calldata and is never broadcast; it proves the verifier itself passes when
  // the payload satisfies R3/R6.
  const controlMinOut = (quoter3000.amountOut * 9950n) / 10_000n;
  const controlMandate = buildMandate({
    owner: ownerAccount.address,
    agent: agentAAccount.address,
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    maxAmountIn: MANDATE_MAX_IN,
    minAmountOut: controlMinOut,
    allowedRouter: UNIVERSAL_ROUTER_2_1_2 as Address,
    recipient: agentBAccount.address,
    deadline: nowUnix + 600n,
    nonce: nowUnix + 1n,
  });
  const controlSignature = await signMandate(ownerAccount, controlMandate);
  const controlCalldata = buildControlCalldata({
    recipient: agentBAccount.address,
    amountIn: PROBE_AMOUNT,
    amountOutMin: controlMinOut,
    deadline: controlMandate.deadline,
  });
  const controlVerified = await verifyUniswapSwap({
    intent: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: PROBE_AMOUNT,
      minAmountOut: controlMinOut,
      recipient: agentBAccount.address,
      router: UNIVERSAL_ROUTER_2_1_2 as Address,
      deadline: controlMandate.deadline,
    },
    mandate: controlMandate,
    signature: controlSignature,
    agent: agentAAccount.address,
    apiQuote: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: PROBE_AMOUNT,
      amountOut: quoter3000.amountOut,
      source: "control-quoter-3000",
    },
    onchainQuote: {
      tokenIn: USDC as Address,
      tokenOut: WETH as Address,
      amountIn: PROBE_AMOUNT,
      amountOut: quoter3000.amountOut,
      source: "control-quoter-3000",
    },
    swap: {
      to: UNIVERSAL_ROUTER_2_1_2 as Address,
      data: controlCalldata,
      value: 0n,
      chainId: CHAIN_ID,
    },
    now: nowUnix,
  });

  const decodedStrict = strictDecode.ok
    ? {
        ok: true,
        deadline: strictDecode.data.deadline.toString(),
        commandTypes: strictDecode.data.commandTypes,
        feeTiers: strictDecode.data.feeTiers,
        swaps: strictDecode.data.swaps.map((swap) => ({
          recipient: swap.recipient,
          amountIn: swap.amountIn.toString(),
          amountOutMin: swap.amountOutMin.toString(),
          tokenIn: swap.tokenIn,
          tokenOut: swap.tokenOut,
          path: swap.path,
          minHopPriceX36: swap.minHopPriceX36?.map((floor) => floor.toString()),
        })),
      }
    : { ok: false, code: strictDecode.code, details: strictDecode.details };

  evidence.swap = {
    request: swapRequest,
    response: swapResponse,
    decodedStrict,
    decodedLenient: decodedSummary,
    effectiveRecipient,
    commandVerdict: commandVerdict.ok
      ? {
          ok: true,
          effectiveFinalRecipient: commandVerdict.effectiveFinalRecipient,
          recipients: commandVerdict.recipients,
        }
      : {
          ok: false,
          code: commandVerdict.code,
          details: commandVerdict.details,
          recipients: commandVerdict.recipients,
        },
    verifier: verified,
  };
  evidence.control = {
    description:
      "Locally built UR 2.1.2 payload (fee 3000 + explicit minHopPriceX36 floors); not the API calldata and never broadcast.",
    calldata: controlCalldata,
    mandate: {
      mandate: controlMandate,
      signature: controlSignature,
    },
    verifier: controlVerified,
  };

  line("STAGE A RESULT");
  console.log("commands:", decodedSummary.commands.map((command) => command.name).join(" -> "));
  console.log("effective recipient:", effectiveRecipient);
  for (const [index, swap] of decodedSummary.swaps.entries()) {
    console.log(`swap[${index}] amountIn:`, swap.amountIn);
    console.log(`swap[${index}] amountOutMin:`, swap.amountOutMin);
    console.log(`swap[${index}] tokenIn:`, swap.tokenIn);
    console.log(`swap[${index}] tokenOut:`, swap.tokenOut);
    console.log(`swap[${index}] path:`, JSON.stringify(swap.path));
    console.log(
      `swap[${index}] minHopPriceX36:`,
      JSON.stringify(swap.minHopPriceX36),
    );
  }
  console.log("execute deadline:", decodedSummary.deadline);
  console.log("strict verifier:", verified.ok ? "ok" : `${verified.code}: ${verified.details}`);
  console.log(
    "control verifier (fee 3000 + explicit floors):",
    controlVerified.ok ? "ok" : `${controlVerified.code}: ${controlVerified.details}`,
  );
  if (verified.diagnostics.length > 0) {
    console.log("diagnostics:");
    for (const diagnostic of verified.diagnostics) {
      console.log(`  - ${diagnostic.code}: ${diagnostic.details}`);
    }
  }
  console.log(
    "permit2:",
    quoteResponse.permitData === null || quoteResponse.permitData === undefined
      ? "permitTransaction returned"
      : "permitData returned",
    "| approval spender:",
    quoteResponse.permitData !== null && quoteResponse.permitData !== undefined
      ? String(
          (quoteResponse.permitData.values as { spender?: unknown }).spender ??
            "unknown",
        )
      : UNIVERSAL_ROUTER_2_1_2,
  );

  const finalBalances = {
    owner: {
      address: ownerAccount.address,
      usdc: (await usdcBalance(ownerAccount.address)).toString(),
      eth: (await ethBalance(ownerAccount.address)).toString(),
      weth: "0",
    },
    agentA: {
      address: agentAAccount.address,
      usdc: (await usdcBalance(agentAAccount.address)).toString(),
      eth: (await ethBalance(agentAAccount.address)).toString(),
      weth: (
        await publicClient.readContract({
          address: WETH as Address,
          abi: ERC20_TRANSFER_ABI,
          functionName: "balanceOf",
          args: [agentAAccount.address],
        })
      ).toString(),
    },
    agentB: {
      address: agentBAccount.address,
      usdc: (await usdcBalance(agentBAccount.address)).toString(),
      eth: (await ethBalance(agentBAccount.address)).toString(),
      weth: (
        await publicClient.readContract({
          address: WETH as Address,
          abi: ERC20_TRANSFER_ABI,
          functionName: "balanceOf",
          args: [agentBAccount.address],
        })
      ).toString(),
    },
  };
  evidence.balances = finalBalances;
  const blockerCodes = [
    ...new Set(verified.diagnostics.map((item) => item.code)),
  ];
  evidence.stageA = {
    status: verified.ok ? "ok" : "blocked",
    code: verified.ok ? null : verified.code,
    details: verified.ok ? null : verified.details,
    blockers: blockerCodes,
    controlStatus: controlVerified.ok ? "ok" : controlVerified.code,
    apiAmountOut: apiAmountOut.toString(),
    quoterAmountOut: quoterApiFee.amountOut.toString(),
    divergenceBps: divergence.toString(),
    decoded: decodedSummary,
    verifierTrace: verified.trace,
    diagnostics: verified.diagnostics,
  };
  evidence.finishedAt = new Date().toISOString();
  evidence.secrets = {
    apiKeyLogged: false,
    note: "No API key or request headers are stored in this evidence file.",
  };

  saveJson(EVIDENCE_PATH, jsonSafe(evidence));

  line("BALANCES");
  for (const [name, balance] of Object.entries(finalBalances)) {
    console.log(
      `${name}: USDC ${formatUnits(BigInt(balance.usdc), USDC_DECIMALS)}, ETH ${formatUnits(BigInt(balance.eth), 18)}, WETH ${formatUnits(BigInt(balance.weth ?? "0"), WETH_DECIMALS)}`,
    );
  }
  console.log(`\nevidence: ${EVIDENCE_PATH}`);
  console.log(`mandate:  ${MANDATE_PATH}`);
  console.log(
    `STAGE A: ${verified.ok ? "OK" : "BLOCKED"} (${verified.ok ? "no broadcast" : verified.code})`,
  );
}

main().catch((error: unknown) => {
  console.error(
    `\nStage A failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
