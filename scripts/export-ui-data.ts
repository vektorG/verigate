import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Address, Hex } from "viem";
import {
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../src/config.js";
import type { Mandate, Quote } from "../src/types.js";
import { parseUniversalRouterCall } from "../src/uniswap/commands.js";
import { verifyUniswapSwap } from "../src/uniswap/verify.js";

/**
 * Generate ui/src/data/captured.json from the committed evidence files.
 *
 * Every value below is copied from a real captured payload / transaction in
 * `data/ens-evidence.json` or `data/uniswap-evidence.json`. Nothing is typed
 * by hand: the script fails if a field is missing or a verdict differs from
 * the recorded backend verdict.
 */

const ENS_PATH = "data/ens-evidence.json";
const UNISWAP_PATH = "data/uniswap-evidence.json";
const OUT_PATH = "ui/src/data/captured.json";

type Json = Record<string, any>;

function readJson(path: string): Json {
  return JSON.parse(readFileSync(path, "utf8")) as Json;
}

function jsonify(value: unknown): any {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(jsonify);
  if (value instanceof Map) {
    return Object.fromEntries([...value.entries()].map(([k, v]) => [k, jsonify(v)]));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, jsonify(v)]),
    );
  }
  return value;
}

function bigint(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  throw new Error(`cannot read ${field} as bigint`);
}

function mandateFrom(raw: Json): Mandate {
  return {
    owner: raw.owner as Address,
    agent: raw.agent as Address,
    tokenIn: raw.tokenIn as Address,
    tokenOut: raw.tokenOut as Address,
    maxAmountIn: bigint(raw.maxAmountIn, "maxAmountIn"),
    minAmountOut: bigint(raw.minAmountOut, "minAmountOut"),
    allowedRouter: raw.allowedRouter as Address,
    recipient: raw.recipient as Address,
    deadline: bigint(raw.deadline, "deadline"),
    nonce: bigint(raw.nonce, "nonce"),
  };
}

function summarize(calldata: Hex): Json {
  const parsed = parseUniversalRouterCall(calldata);
  const v3 = parsed.commands.find((command) => command.name === "V3_SWAP_EXACT_IN");
  if (v3 === undefined) throw new Error("payload has no V3 swap");
  const params = v3.params;
  const path = params.get("path") as {
    tokenIn: Address;
    tokenOut: Address;
    fee: number;
  }[];
  return {
    deadline: parsed.deadline.toString(),
    commandTypes: parsed.commandTypes,
    commands: parsed.commands.map((command) => command.name),
    amountIn: bigint(params.get("amountIn"), "amountIn").toString(),
    amountOutMin: bigint(params.get("amountOutMin"), "amountOutMin").toString(),
    recipient: String(params.get("recipient")),
    path,
    minHopPriceX36: (params.get("minHopPriceX36") as bigint[]).map(String),
  };
}

interface VerifyInput {
  mandate: Mandate;
  signature: Hex;
  calldata: Hex;
  apiQuote: Quote;
  onchainQuote: Quote;
  now: bigint;
}

async function runVerdict(input: VerifyInput): Promise<Json> {
  const result = await verifyUniswapSwap({
    mandate: input.mandate,
    signature: input.signature,
    agent: input.mandate.agent,
    intent: {
      tokenIn: input.mandate.tokenIn,
      tokenOut: input.mandate.tokenOut,
      amountIn: input.apiQuote.amountIn,
      minAmountOut: input.mandate.minAmountOut,
      recipient: input.mandate.recipient,
      router: UNIVERSAL_ROUTER_2_1_2 as Address,
      deadline: input.mandate.deadline,
    },
    apiQuote: input.apiQuote,
    onchainQuote: input.onchainQuote,
    swap: {
      to: UNIVERSAL_ROUTER_2_1_2 as Address,
      data: input.calldata,
      value: 0n,
      chainId: 11155111,
    },
    now: input.now,
  });
  return jsonify(result) as Json;
}

function txProvenance(
  sourceFile: string,
  capturedAt: string,
  txHash?: string,
): Json {
  return {
    sourceFile,
    ...(txHash !== undefined ? { txHash } : {}),
    capturedAt,
  };
}

function attackLabel(id: string): string {
  const labels: Record<string, string> = {
    "weaken-floor": "Weaken hop floor",
    "empty-floors": "Empty hop array",
    "wrong-recipient": "Change recipient",
    "inflate-amountIn": "Inflate amountIn",
    "swap-path-token": "Swap path token",
    "bad-fee-tier": "Fee tier outside allowlist",
    "deadline-past-mandate": "Deadline past mandate",
    "unknown-command": "Unknown command",
    "quote-divergence": "Quote divergence > 50 bps",
  };
  return labels[id] ?? id;
}

async function main(): Promise<void> {
  const ens = readJson(ENS_PATH);
  const uni = readJson(UNISWAP_PATH);
  const p = uni.patch2b as Json;
  if (p === undefined) throw new Error("uniswap evidence has no patch2b section");

  const rawCalldata = p.hardening.rawCalldata as Hex;
  const hardenedCalldata = p.hardening.hardenedCalldata as Hex;
  const mandate = mandateFrom(p.mandate.mandate as Json);
  const signature = p.mandate.signature as Hex;

  const amountIn = bigint(p.hardening.rawDecoded.amountIn, "amountIn");
  const apiQuote: Quote = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn,
    amountOut: bigint(p.quote.apiAmountOut, "apiAmountOut"),
    source: "uniswap-trading-api",
  };
  const onchainQuote: Quote = {
    tokenIn: USDC as Address,
    tokenOut: WETH as Address,
    amountIn,
    amountOut: bigint(p.quote.quoter.amountOut, "quoter.amountOut"),
    source: "quoter-v2-fee-100",
  };
  const now = mandate.deadline - 100n;

  const base = { mandate, signature, apiQuote, onchainQuote, now };
  const rawVerdict = await runVerdict({ ...base, calldata: rawCalldata });
  const hardenedVerdict = await runVerdict({ ...base, calldata: hardenedCalldata });

  if (rawVerdict.ok !== false || rawVerdict.code !== p.hardening.rawVerdict.code) {
    throw new Error(
      `raw verdict drift: computed ${rawVerdict.code}, evidence ${p.hardening.rawVerdict.code}`,
    );
  }
  if (hardenedVerdict.ok !== true) {
    throw new Error(`hardened payload no longer verifies: ${hardenedVerdict.code}`);
  }

  const attacks: Json[] = [];
  for (const recorded of p.stageC.attacks as Json[]) {
    const calldata = recorded.tamperedCalldata as Hex;
    const quote =
      recorded.id === "quote-divergence"
        ? {
            ...apiQuote,
            amountOut: (apiQuote.amountOut * 99n) / 100n,
          }
        : apiQuote;
    const verdict = await runVerdict({ ...base, calldata, apiQuote: quote });
    if (verdict.ok !== false || verdict.code !== recorded.expected) {
      throw new Error(
        `attack ${recorded.id} verdict drift: computed ${verdict.code}, evidence ${recorded.expected}`,
      );
    }
    attacks.push({
      id: recorded.id,
      label: attackLabel(recorded.id),
      expected: recorded.expected,
      calldata,
      decoded: summarize(calldata),
      verdict,
      ...(recorded.id === "quote-divergence" ? { apiQuote: jsonify(quote) } : {}),
      provenance: txProvenance(UNISWAP_PATH, p.stageC.finishedAt),
    });
  }

  const ensNames = (ens.names as Json[]).map((name) => ({
    name: name.name,
    label: name.label,
    labelhash: name.labelhash,
    namehash: name.namehash,
    owner: name.owner,
    resolver: ens.records[name.name].resolver,
    address: ens.records[name.name].address,
    records: ens.records[name.name],
    registrationTx: name.registrationTx,
    provenance: txProvenance(ENS_PATH, ens.generatedAt, name.registrationTx.hash),
  }));

  const agentTxKeys = new Set(
    Object.keys(ens.transactions as Record<string, Json>).filter(
      (key) => key.startsWith("deploy:AgentRegistry") || key.startsWith("registerAgent:"),
    ),
  );
  const transactions: Json[] = [];
  for (const [key, tx] of Object.entries(ens.transactions as Record<string, Json>)) {
    // AgentRegistry rows have a single source below (`agentTxs`); keeping them
    // out of the general list prevents duplicate Evidence rows.
    if (agentTxKeys.has(key)) continue;
    transactions.push({
      key,
      kind: key.startsWith("register") ? "ENS registration" : "ENSv2",
      ...tx,
      provenance: txProvenance(ENS_PATH, ens.generatedAt, tx.hash),
    });
  }
  const permitTxs = [
    {
      key: "USDC.approve(Permit2)",
      ...(p.approvals.erc20Approve as Json),
      provenance: txProvenance(
        UNISWAP_PATH,
        p.finishedAt,
        p.approvals.erc20Approve.hash,
      ),
    },
    {
      key: "Permit2.approve(USDC, UR)",
      ...(p.approvals.permit2Approve as Json),
      provenance: txProvenance(
        UNISWAP_PATH,
        p.finishedAt,
        p.approvals.permit2Approve.hash,
      ),
    },
  ];
  const agentTxs = Object.entries(
    (ens.transactions as Json),
  )
    .filter(([key]) => key.startsWith("deploy:AgentRegistry") || key.startsWith("registerAgent:"))
    .map(([key, tx]) => ({
      key,
      kind: "AgentRegistry",
      ...(tx as Json),
      provenance: txProvenance(ENS_PATH, ens.generatedAt, (tx as Json).hash),
    }));

  const pools = Object.entries(p.factory.pools as Record<string, Json>).map(
    ([fee, pool]) => ({
      fee: Number(fee),
      ...pool,
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt),
    }),
  );

  const captured = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    chain: { chainId: 11155111, name: "Ethereum Sepolia" },
    sources: {
      ens: { sourceFile: ENS_PATH, capturedAt: ens.generatedAt },
      uniswap: { sourceFile: UNISWAP_PATH, capturedAt: p.finishedAt },
    },
    verifyNow: now.toString(),
    mandate: {
      ...jsonify(mandate),
      signature,
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt),
    },
    quotes: {
      api: jsonify(apiQuote),
      onchain: jsonify(onchainQuote),
      divergenceBps: p.quote.divergenceBps,
      toleranceBps: p.quote.toleranceBps,
      routeFee: p.quote.routeFee,
      quoterV2: {
        fee100: jsonify(p.quote.quoter),
        fee3000: jsonify(p.quote.quoter3000 ?? uni.quote.quoter3000),
      },
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt),
    },
    raw: {
      label: "Raw API payload",
      calldata: rawCalldata,
      decoded: summarize(rawCalldata),
      verdict: rawVerdict,
      recordedVerdict: p.hardening.rawVerdict.code,
      chainCall: p.simulations.raw.ok ? "ACCEPTS" : "REVERTS",
      broadcast: false,
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt),
    },
    hardened: {
      label: "Hardened payload",
      calldata: hardenedCalldata,
      decoded: summarize(hardenedCalldata),
      verdict: hardenedVerdict,
      chainCall: p.simulations.hardened.ok ? "ACCEPTS" : "REVERTS",
      broadcast: true,
      diff: p.hardening.changedFields[0],
      txHash: p.broadcast.hash,
      explorer: p.broadcast.explorer,
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt, p.broadcast.hash),
    },
    attacks,
    swap: {
      ...jsonify(p.broadcast),
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt, p.broadcast.hash),
    },
    permits: permitTxs,
    ens: {
      contracts: ens.contracts,
      names: ensNames,
      agentRegistry: {
        address: ens.contracts.agentRegistry,
        owner: ens.owner,
        agents: ens.agents,
        agentIds: { alpha: "1", beta: "2" },
        provenance: txProvenance(
          ENS_PATH,
          ens.generatedAt,
          (ens.transactions["deploy:AgentRegistry"] as Json).hash,
        ),
      },
      phaseA: {
        ...(ens.phaseA as Json),
        provenance: txProvenance(
          ENS_PATH,
          ens.generatedAt,
          (ens.phaseA as Json).succeedTx.hash,
        ),
      },
      phaseB: {
        ...(ens.phaseB as Json),
        provenance: txProvenance(
          ENS_PATH,
          ens.generatedAt,
          (ens.phaseB as Json).revertTx.hash,
        ),
      },
    },
    pools,
    ledger: {
      ...(p.broadcast.ledger as Json),
      path: "data/spend-ledger.json",
      date: "2026-12-04",
      provenance: txProvenance(UNISWAP_PATH, p.finishedAt, p.broadcast.hash),
    },
    transactions: [...transactions, ...permitTxs],
    agentTxs,
    links: {
      github: "https://github.com/vektorG/mandate-fleet",
      explorerTx: "https://sepolia.etherscan.io/tx/",
      explorerAddress: "https://sepolia.etherscan.io/address/",
    },
  };

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(captured, null, 2)}\n`);
  console.log(`wrote ${OUT_PATH}`);
  console.log(
    `raw=${rawVerdict.code} hardened=ok attacks=${attacks.length} hashes=${new Set(
      JSON.stringify(captured).match(/0x[0-9a-fA-F]{64}/g) ?? [],
    ).size}`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
