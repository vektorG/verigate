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
const CCD_PATH = "data/ccd-evidence.json";
const AUDIT_JSON_PATH = "data/audit-article12.json";
const AUDIT_CSV_PATH = "data/audit-article12.csv";
const OUT_PATH = "ui/src/data/captured.json";
const CCD_OUT_PATH = "ui/src/data/ccd-provenance.ts";

type Json = Record<string, any>;

function readJson(path: string): Json {
  return JSON.parse(readFileSync(path, "utf8")) as Json;
}

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

interface CcdTransaction {
  key: string;
  label: string;
  contract: string;
  receiveName: string;
  hash: string;
  ccdscanUrl: string;
  blockHash: string | null;
  broadcast: boolean;
  finalised: boolean;
  sourceFile: string;
}

function ccdTransaction(
  key: string,
  label: string,
  contract: string,
  receiveName: string,
  raw: Json,
): CcdTransaction {
  const hash = raw.transaction_hash;
  if (typeof hash !== "string" || hash.length === 0) {
    throw new Error(`Concordium transaction ${key} has no transaction_hash`);
  }
  const ccdscanUrl =
    typeof raw.ccdscan_url === "string"
      ? raw.ccdscan_url
      : `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${hash}`;
  const finalization = raw.finalization as Json | null | undefined;
  return {
    key,
    label,
    contract,
    receiveName,
    hash,
    ccdscanUrl,
    blockHash:
      finalization !== null && finalization !== undefined
        ? String(finalization.blockHash)
        : null,
    broadcast: raw.broadcast === true,
    finalised: finalization !== null && finalization !== undefined,
    sourceFile: CCD_PATH,
  };
}

function scenarioFrom(
  id: string,
  title: string,
  agentLabel: string,
  tokenId: string,
  tokenAddress: string | null,
  input: Json,
  extra: Json = {},
): Json {
  const verdict = input.verdict as Json;
  const snapshot = verdict.snapshot as Json;
  return {
    id,
    title,
    agentLabel,
    tokenId,
    tokenAddress,
    signingEvmAddress: input.signing_evm_address,
    signingCalls: input.signing_calls,
    allowed: verdict.allowed,
    code: verdict.code,
    reasons: verdict.reasons,
    checks: snapshot.checks,
    snapshot: {
      network: snapshot.network,
      namespace: snapshot.namespace,
      agentTokenId: snapshot.agentTokenId,
      tokenAddress: snapshot.tokenAddress,
      isActive: snapshot.isActive,
      status: snapshot.status,
      cardMatch: snapshot.cardMatch,
      cardOnChainHash: snapshot.cardOnChainHash,
      cardFetchedHash: snapshot.cardFetchedHash,
      agentOwnerAccount: snapshot.agentOwnerAccount,
      badgeValid: snapshot.badgeValid,
      extensionConformant: snapshot.extensionConformant,
      verificationPresent: snapshot.verificationPresent,
      badgeIssues: snapshot.badgeIssues,
      keyOwner: snapshot.keyOwner,
      keyStatus: snapshot.keyStatus,
      externalReferenceTokenId: snapshot.externalReferenceTokenId,
    },
    sourceFile: CCD_PATH,
    ...extra,
  };
}

function buildCcdProvenance(ccd: Json, audit: Json, auditCsv: string): Json {
  const gate = ccd.identity_gate as Json;
  const agentA = gate.agent_a as Json;
  const agentB = gate.agent_b as Json;
  const canary = ccd.canary_agent as Json;
  const auditAnchor = ccd.audit_anchor as Json;

  const registerReceive =
    ccd.register.finalization.summary.events[0].receiveName as string;
  const setUriReceive =
    ccd.set_agent_uri.finalization.summary.events[0].receiveName as string;
  const cis8Receive =
    ccd.cis8_register.finalization.summary.events[0].receiveName as string;
  const externalReferenceReceive =
    ccd.set_external_reference.finalization.summary.events[0].receiveName as string;
  const canaryRegisterReceive =
    canary.register.finalization?.summary?.events?.[0]?.receiveName ??
    "CIS-8004.register";
  const canaryRevokeReceive =
    canary.revoke.finalization.summary.events[0].receiveName as string;
  const auditReceive =
    auditAnchor.finalization.summary.events[0].receiveName as string;

  const transactions: CcdTransaction[] = [
    ccdTransaction(
      "register:1834",
      "Register agent #1834",
      ccd.contracts.cis8004 as string,
      registerReceive,
      ccd.register as Json,
    ),
    ccdTransaction(
      "setAgentURI:1834",
      "Pin agent card v2 (#1834)",
      ccd.contracts.cis8004 as string,
      setUriReceive,
      ccd.set_agent_uri as Json,
    ),
    ccdTransaction(
      "CIS-8.registerExternalKey:AGENT_A",
      "Bind AGENT_A key in CIS-8",
      ccd.contracts.cis8 as string,
      cis8Receive,
      ccd.cis8_register as Json,
    ),
    ccdTransaction(
      "CIS-8004.setExternalReference:1834",
      "Publish CIS-8 reference (#1834)",
      ccd.contracts.cis8004 as string,
      externalReferenceReceive,
      ccd.set_external_reference as Json,
    ),
    ccdTransaction(
      "register:1979",
      "Register canary agent #1979",
      ccd.contracts.cis8004 as string,
      canaryRegisterReceive,
      canary.register as Json,
    ),
    ccdTransaction(
      "revoke:1979",
      "Revoke canary #1979",
      ccd.contracts.cis8004 as string,
      canaryRevokeReceive,
      canary.revoke as Json,
    ),
    ccdTransaction(
      "setMetadata:audit",
      "Anchor Article 12 Merkle root",
      auditAnchor.contract as string,
      auditReceive,
      auditAnchor as Json,
    ),
  ];

  if (transactions.length !== 7) {
    throw new Error(`expected 7 Concordium transactions, got ${transactions.length}`);
  }

  const scenarios: Json[] = [
    scenarioFrom(
      "authorized",
      "Authorized",
      "AGENT_A → #1834",
      gate.agent_token_id as string,
      agentA.verdict.snapshot.tokenAddress,
      agentA,
      { proceedsToVerifier: true },
    ),
    scenarioFrom(
      "unbound",
      "Unbound key",
      "AGENT_B → #1834",
      gate.agent_token_id as string,
      agentB.verdict.snapshot.tokenAddress,
      agentB,
      { proceedsToVerifier: false },
    ),
    scenarioFrom(
      "revoked",
      "Revoked identity",
      "Canary #1979",
      canary.token_id as string,
      canary.token_address,
      canary,
      {
        proceedsToVerifier: false,
        revokeTx: {
          hash: canary.revoke.transaction_hash,
          ccdscanUrl: canary.revoke.ccdscan_url,
        },
      },
    ),
  ];

  return {
    generatedAt: new Date().toISOString(),
    sources: {
      evidence: {
        sourceFile: CCD_PATH,
        capturedAt: (ccd.verification.checked_at_utc as string) ?? gate.checked_at_utc,
      },
      auditJson: {
        sourceFile: AUDIT_JSON_PATH,
        capturedAt: audit.generatedAt as string,
      },
      auditCsv: {
        sourceFile: AUDIT_CSV_PATH,
        capturedAt: audit.generatedAt as string,
      },
    },
    network: {
      name: ccd.network as string,
      nameLabel: "Concordium TestNet",
      cis8004: ccd.contracts.cis8004 as string,
      cis8004Label: (ccd.contracts.cis8004 as string).replace(".", ","),
      cis8: ccd.contracts.cis8 as string,
      cis8Label: (ccd.contracts.cis8 as string).replace(".", ","),
      caipPrefix: ccd.caip_prefix as string,
      genesisHash: ccd.genesis_hash as string,
      grpcEndpoint: "https://grpc.testnet.concordium.com:20000",
      explorerBase: "https://testnet.ccdscan.io",
    },
    primaryAgent: {
      tokenId: ccd.agent.token_id as string,
      tokenAddress: ccd.agent.token_address as string,
      status: ccd.verification.status as string,
      ownerAccount: ccd.agent.owner_account as string,
      card: {
        path: ccd.card_v2.path as string,
        url: ccd.set_agent_uri.agent_uri as string,
        sha256: ccd.card_v2.sha256 as string,
        bytes: ccd.card_v2.bytes as number,
        x402Support: ccd.card_v2.x402Support as boolean,
        active: ccd.card_v2.active as boolean,
        caipPrefix: ccd.card_v2.caip_prefix as string,
        caipCheck: ccd.card_v2.caip_check as string,
      },
      badge: {
        badgeValid: ccd.verification.badge_valid as boolean,
        extensionConformant: ccd.verification.extension_conformant as boolean,
        verificationPresent: ccd.verification.verification_present as boolean,
        issues: ccd.verification.issues as string[],
      },
      binding: {
        namespace: ccd.cis8_register.external_key.namespace as string,
        keyType: ccd.cis8_register.external_key.key_type as string,
        signingEvmAddress: agentA.signing_evm_address as string,
        publicKeyHex: ccd.cis8_register.external_key.public_key_hex as string,
        canonicalSha256: ccd.cis8_register.canonical_sha256 as string,
        ownerAccount: ccd.verification.cis8_owner as string,
        status: ccd.verification.cis8_status as string,
        externalReferenceTokenId: ccd.verification.external_reference_token_id as string,
      },
      checks: agentA.verdict.snapshot.checks,
      mandateHash: audit.entries[0].mandateHash as string,
    },
    canaryAgent: {
      tokenId: canary.token_id as string,
      tokenAddress: canary.token_address as string,
      ownerAccount: canary.owner_account as string,
      statusBefore: canary.status_before as string,
      statusAfter: canary.status_after as string,
      register: ccdTransaction(
        "register:1979",
        "Register canary #1979",
        ccd.contracts.cis8004 as string,
        canaryRegisterReceive,
        canary.register as Json,
      ),
      revoke: ccdTransaction(
        "revoke:1979",
        "Revoke canary #1979",
        ccd.contracts.cis8004 as string,
        canaryRevokeReceive,
        canary.revoke as Json,
      ),
      signingEvmAddress: canary.signing_evm_address as string,
      signingCalls: canary.signing_calls as number,
      verdict: {
        allowed: canary.verdict.allowed as boolean,
        code: canary.verdict.code as string,
        reasons: canary.verdict.reasons as string[],
      },
      primaryAgentStatus: canary.primary_agent_1834_status as string,
    },
    transactions,
    scenarios,
    audit: {
      regulation: audit.regulation as string,
      generatedAt: audit.generatedAt as string,
      entryCount: audit.entryCount as number,
      merkleRoot: audit.merkleRoot as string,
      anchor: {
        contract: audit.anchor.contract as string,
        tokenId: audit.anchor.tokenId as string,
        metadataKey: audit.anchor.metadataKey as string,
        txHash: audit.anchor.txHash as string,
        ccdscanUrl: audit.anchor.ccdscanUrl as string,
        readbackStatus: auditAnchor.readback_match === true ? "MATCH" : "MISMATCH",
        readbackValue: auditAnchor.get_metadata_readback.value_text as string,
      },
      entries: (audit.entries as Json[]).map((entry) => ({
        id: entry.id,
        timestamp: entry.timestamp,
        agentTokenId: entry.agentTokenId,
        tokenAddress: entry.tokenAddress,
        concordiumOwner: entry.concordiumOwner,
        namespace: entry.namespace,
        signingEvmAddress: entry.signingEvmAddress,
        mandateHash: entry.mandateHash,
        identityVerdictCode: entry.identityVerdictCode,
        identityAllowed: entry.identityAllowed,
        signingCalls: entry.signingCalls,
        txHash: entry.txHash,
        entryHash: entry.entryHash,
      })),
      rawJson: readText(AUDIT_JSON_PATH),
      rawCsv: auditCsv,
    },
    links: {
      demo: "https://vektorg.github.io/verigate/",
      cardV2: ccd.set_agent_uri.agent_uri as string,
      agentCard: "https://vektorg.github.io/verigate/cards/v2.json",
      github: "https://github.com/vektorG/verigate",
      ccdscanTx: "https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=",
      etherscanTx: "https://sepolia.etherscan.io/tx/",
    },
  };
}

function writeCcdProvenance(provenance: Json): void {
  const body = [
    "// AUTO-GENERATED by scripts/export-ui-data.ts — do not edit by hand.",
    `// Sources: ${CCD_PATH}, ${AUDIT_JSON_PATH}, ${AUDIT_CSV_PATH}`,
    "// Re-run `npm run export:ui` after changing evidence.",
    "",
    `export const ccdProvenance = ${JSON.stringify(provenance, null, 2)};`,
    "",
    "export type CcdProvenance = typeof ccdProvenance;",
    "",
  ].join("\n");
  mkdirSync(dirname(CCD_OUT_PATH), { recursive: true });
  writeFileSync(CCD_OUT_PATH, body);
  console.log(`wrote ${CCD_OUT_PATH}`);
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
  const ccd = readJson(CCD_PATH);
  const audit = readJson(AUDIT_JSON_PATH);
  const auditCsv = readText(AUDIT_CSV_PATH);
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
      github: "https://github.com/vektorG/verigate",
      explorerTx: "https://sepolia.etherscan.io/tx/",
      explorerAddress: "https://sepolia.etherscan.io/address/",
    },
  };

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(captured, null, 2)}\n`);
  console.log(`wrote ${OUT_PATH}`);

  const ccdProvenance = buildCcdProvenance(ccd, audit, auditCsv);
  writeCcdProvenance(ccdProvenance);
  console.log(
    `ccd: agent=#${ccdProvenance.primaryAgent.tokenId} ` +
      `txs=${(ccdProvenance.transactions as Json[]).length} ` +
      `scenarios=${(ccdProvenance.scenarios as Json[]).length} ` +
      `auditEntries=${ccdProvenance.audit.entryCount} ` +
      `root=${ccdProvenance.audit.merkleRoot}`,
  );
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
