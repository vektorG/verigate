import { useEffect, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { captured } from "../lib/captured";
import { ccdProvenance } from "../data/ccd-provenance";
import { readPoolLiquidity } from "../lib/ens";
import { formatUsdc, formatWeth, shortHash } from "../lib/format";
import { CopyButton, Prov } from "./Provenance";

type PoolRead = { status: "reading" | "live" | "error"; liquidity?: bigint; tick?: number; error?: string };

const TWO_PLANES = [
  { tag: "01", title: "Identity", body: "CIS-8004 active & card hash" },
  { tag: "02", title: "Binding", body: "CIS-8 secp256k1 key link" },
  { tag: "03", title: "Mandate", body: "EIP-712 token & cap bounds" },
  { tag: "04", title: "Hardening", body: "Derive minHopPriceX36" },
  { tag: "05", title: "Verify ×8", body: "264/264 decoder parity" },
  { tag: "06", title: "Broadcast", body: "Signer only on allow" },
];

function TwoPlanes({ sepoliaCount }: { sepoliaCount: number }) {
  return (
    <section className="flex flex-col gap-6 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="font-headline text-headline-md text-dark-on-surface">Two planes, one gate</h2>
        <span className="font-mono text-mono-sm text-dark-primary">
          {sepoliaCount} SEPOLIA TXS · {ccdProvenance.transactions.length} CONCORDIUM TXS
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {TWO_PLANES.map((step) => (
          <div
            key={step.tag}
            className="flex flex-col gap-1 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4"
          >
            <span
              className={`font-mono text-mono-sm ${
                step.tag === "06" ? "text-live-emerald" : "text-dark-primary"
              }`}
            >
              {step.tag}
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">{step.title}</span>
            <span className="font-body text-body-md text-dark-on-surface-variant">{step.body}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TxRows({
  rows,
  empty,
}: {
  rows: { key: string; kind: string; hash: string; block: string; status: string; explorer: string }[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="px-4 py-3 text-[12px] text-muted">{empty}</p>;
  }
  return (
    <div>
      {rows.map((row) => (
        <div
          key={`${row.key}-${row.hash}`}
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 border-t border-line px-4 py-2.5"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] text-primary">{row.key}</p>
            <span className="mt-0.5 flex items-center gap-1">
              <span className="font-mono text-[11px] text-secondary" title={row.hash}>
                {shortHash(row.hash)}
              </span>
              <CopyButton value={row.hash} />
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-4 text-[12px]">
            <span className="hidden text-secondary sm:inline">{row.kind}</span>
            <span className="hidden text-muted sm:inline">block {row.block}</span>
            <span
              className={`inline-flex items-center gap-1.5 ${
                row.status === "success"
                  ? "text-passed"
                  : row.status === "reverted"
                    ? "text-blocked"
                    : "text-muted"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  row.status === "success"
                    ? "bg-passed"
                    : row.status === "reverted"
                      ? "bg-blocked"
                      : "bg-muted"
                }`}
              />
              {row.status}
            </span>
            <a
              href={row.explorer}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-secondary transition-colors hover:text-primary"
            >
              Etherscan
              <ExternalLink size={10} strokeWidth={1.5} />
            </a>
          </div>
        </div>
      ))}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  title,
  copy,
  mono = false,
}: {
  label: string;
  value: string;
  sub?: string;
  title?: string;
  copy?: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0 py-5 pr-5">
      <p className="text-[12px] text-secondary">{label}</p>
      <p className={`mt-1.5 flex min-w-0 items-center gap-1.5 text-[16px] text-primary ${mono ? "font-mono text-[13px]" : "font-medium"}`}>
        <span className="min-w-0 break-all" title={title}>{value}</span>
        {copy ? <CopyButton value={copy} /> : null}
      </p>
      {sub !== undefined ? <p className="mt-0.5 text-[12px] text-muted">{sub}</p> : null}
    </div>
  );
}

export function Evidence() {
  const [pools, setPools] = useState<Record<string, PoolRead>>({});
  const [refreshing, setRefreshing] = useState(false);

  const loadPools = async () => {
    setRefreshing(true);
    const next: Record<string, PoolRead> = {};
    await Promise.all(
      captured.pools.map(async (pool) => {
        try {
          const read = await readPoolLiquidity(pool.address);
          next[pool.address] = { status: "live", ...read };
        } catch (error) {
          next[pool.address] = {
            status: "error",
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    setPools(next);
    setRefreshing(false);
  };

  useEffect(() => {
    void loadPools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const swap = captured.swap;
  const ledger = captured.ledger;
  const raw = captured.raw;
  const hardened = captured.hardened;
  // Deduplicate by hash so a transaction can never render twice even if the
  // generated snapshot contains the same row in two groups.
  const seenHashes = new Set<string>();
  const allTransactions = [...captured.transactions, ...captured.agentTxs].filter(
    (row) => {
      if (seenHashes.has(row.hash)) return false;
      seenHashes.add(row.hash);
      return true;
    },
  );
  const poolsUnavailable =
    Object.keys(pools).length > 0 &&
    Object.values(pools).some((pool) => pool.status === "error");

  return (
    <div className="space-y-24">
      <section className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-headline text-headline-lg-mobile text-dark-on-surface md:text-headline-lg">
            Evidence
          </h2>
          <p className="max-w-2xl font-body text-body-lg text-dark-on-surface-variant">
            Every value has a source file and a transaction. Concordium rows trace back to{" "}
            <span className="font-mono text-mono-md text-dark-on-surface">data/ccd-evidence.json</span>
            ; Sepolia rows trace back to{" "}
            <span className="font-mono text-mono-md text-dark-on-surface">data/ens-evidence.json</span>{" "}
            or{" "}
            <span className="font-mono text-mono-md text-dark-on-surface">
              data/uniswap-evidence.json
            </span>{" "}
            through the generated provenance records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Prov kind="RECORDED" meta={ccdProvenance.sources.evidence} />
          <Prov kind="RECORDED" meta={captured.sources.uniswap} />
          <button
            type="button"
            onClick={() => void loadPools()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded border border-dark-outline-variant bg-dark-surface-container-low px-3 py-2 font-label text-label-lg text-dark-on-surface transition-colors duration-state-change hover:border-dark-outline hover:bg-dark-surface-container disabled:opacity-50"
          >
            <RefreshCw size={13} strokeWidth={1.75} className={refreshing ? "animate-spin" : ""} />
            Re-read liquidity
          </button>
        </div>
      </section>

      <TwoPlanes sepoliaCount={allTransactions.length} />

      <section className="overflow-hidden rounded-md border border-dark-outline-variant bg-dark-surface-container-low">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
          <div>
            <h2 className="text-[14px] font-medium text-primary">
              Concordium testnet transactions
            </h2>
            <p className="mt-0.5 text-[12px] text-secondary">
              Identity plane · {ccdProvenance.transactions.length} live transactions
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-field border border-line bg-bg px-2 py-1 text-[11px] text-secondary">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            {ccdProvenance.network.nameLabel} · CIS-8004{" "}
            {ccdProvenance.network.cis8004Label}
          </span>
        </div>
        <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_120px] gap-4 border-b border-line px-4 py-2 text-[11px] text-secondary sm:grid">
          <span>Transaction</span>
          <span>Receive name</span>
          <span>Hash</span>
          <span>Status</span>
        </div>
        {ccdProvenance.transactions.map((tx) => (
          <div
            key={tx.hash}
            className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-b border-line px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_120px] sm:items-center"
          >
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <p className="truncate text-[12.5px] text-primary" title={tx.label}>
                {tx.label}
              </p>
              <p className="mt-0.5 font-mono text-[10.5px] text-muted">
                contract {tx.contract}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10.5px] text-muted sm:hidden">Receive</p>
              <p className="truncate font-mono text-[10.5px] text-secondary" title={tx.receiveName}>
                {tx.receiveName}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10.5px] text-muted sm:hidden">Hash</p>
              <span className="flex items-center gap-1.5">
                <span className="truncate font-mono text-[10.5px] text-secondary" title={tx.hash}>
                  {shortHash(tx.hash)}
                </span>
                <CopyButton value={tx.hash} />
              </span>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-start sm:gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-passed">
                <span className="h-1.5 w-1.5 rounded-full bg-passed" />
                {tx.finalised ? "finalised" : "broadcast"}
              </span>
              <a
                href={tx.ccdscanUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] text-secondary transition-colors hover:text-primary"
              >
                CCDScan
                <ExternalLink size={10} strokeWidth={1.5} />
              </a>
            </div>
          </div>
        ))}
        <p className="border-t border-line px-4 py-2.5 text-[11.5px] leading-relaxed text-secondary">
          Primary agent #{ccdProvenance.primaryAgent.tokenId} remains{" "}
          <span className="text-passed">{ccdProvenance.primaryAgent.status}</span>. The canary #
          {ccdProvenance.canaryAgent.tokenId} was revoked live:{" "}
          <span className="text-blocked">{ccdProvenance.canaryAgent.statusAfter}</span>.
        </p>
      </section>

      <section className="grid grid-cols-1 border-t border-line sm:grid-cols-3 sm:divide-x sm:divide-line">
        <Stat
          label="Hardened swap"
          value={shortHash(hardened.txHash)}
          title={hardened.txHash}
          copy={hardened.txHash}
          sub={`block ${swap.block} · ${swap.status}`}
          mono
        />
        <Stat
          label="Gas paid"
          value={`${(BigInt(swap.gasUsed) * BigInt(swap.effectiveGasPrice)).toString()} wei`}
          sub={`gasUsed ${swap.gasUsed}`}
        />
        <Stat
          label="Spend ledger"
          value={formatUsdc(ledger.spentAfter)}
          sub={`+${formatUsdc(ledger.added)} on ${ledger.date}`}
        />
      </section>

      <section className="border-l-2 border-accent/60 py-1 pl-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[13px] font-medium text-primary">The raw payload was never broadcast</h2>
          <Prov kind="RECORDED" meta={raw.provenance} />
        </div>
        <p className="mt-1.5 max-w-4xl text-[12.5px] leading-relaxed text-secondary">
          The raw payload simulated successfully on-chain (Chain{" "}
          <span className="text-primary">{raw.chainCall}</span>) but the guardrail blocked it with{" "}
          <span className="font-mono text-[11.5px] text-blocked">{raw.verdict.code}</span>, so it was
          never signed and never sent. The only swap transaction is the hardened payload, which
          added the missing per-hop floor:
        </p>
        <a
          href={hardened.explorer ?? "#"}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex max-w-full items-center gap-1 break-all font-mono text-[11px] text-secondary hover:text-primary hover:underline"
        >
          {hardened.txHash}
          <ExternalLink size={10} strokeWidth={1.5} className="shrink-0" />
        </a>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="overflow-hidden border-t border-line">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
            <h2 className="text-[14px] font-medium text-primary">Swap receipt</h2>
            <Prov kind="RECORDED" meta={swap.provenance} />
          </div>
          <div className="grid sm:grid-cols-2 sm:divide-x sm:divide-line">
            <div className="min-w-0 p-4">
              <p className="text-[12px] text-secondary">Agent WETH delta</p>
              <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight text-accent">
                {formatWeth(swap.agentBWethDelta)}
              </p>
              <p className="mt-1 text-[11px] text-muted">
                before {formatWeth(swap.agentBWethBefore)} → after {formatWeth(swap.agentBWethAfter)}
              </p>
              <p className="mt-4 text-[12px] text-secondary">Hardened amountOutMin</p>
              <p className="mt-1 break-all font-mono text-[11px] text-primary">{swap.minAmountOut}</p>
            </div>
            <div className="border-t border-line p-4 sm:border-t-0">
              <p className="text-[12px] text-secondary">Pool state · before / after</p>
              <div className="mt-2 space-y-0 text-[12px]">
                <div className="flex justify-between gap-3 border-b border-line py-1.5">
                  <span className="text-secondary">Address</span>
                  <span className="min-w-0 truncate font-mono text-[11px] text-primary">
                    {shortHash(swap.poolBefore.address)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 border-b border-line py-1.5">
                  <span className="text-secondary">Liquidity</span>
                  <span className="min-w-0 truncate text-primary">
                    {swap.poolBefore.liquidity} → {swap.poolAfter.liquidity}
                  </span>
                </div>
                <div className="flex justify-between gap-3 py-1.5">
                  <span className="text-secondary">Tick</span>
                  <span className="text-primary">{swap.poolBefore.tick} → {swap.poolAfter.tick}</span>
                </div>
              </div>
              <a
                href={`https://sepolia.etherscan.io/tx/${swap.hash}`}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-[12px] text-secondary hover:text-primary hover:underline"
              >
                View swap transaction
                <ExternalLink size={10} strokeWidth={1.5} />
              </a>
            </div>
          </div>
        </div>

        <div className="border-t border-line">
          <div className="border-b border-line px-4 py-3.5">
            <h2 className="text-[14px] font-medium text-primary">Spend ledger entry</h2>
          </div>
          <div className="px-4 py-1.5 text-[12px]">
            <div className="flex justify-between gap-3 border-b border-line py-2">
              <span className="text-secondary">Path</span>
              <span className="min-w-0 truncate font-mono text-[11px] text-primary" title={ledger.path}>
                {ledger.path.split("/").slice(-2).join("/")}
              </span>
            </div>
            <div className="flex justify-between gap-3 border-b border-line py-2">
              <span className="text-secondary">Spent before</span>
              <span className="text-primary">{formatUsdc(ledger.spentBefore)}</span>
            </div>
            <div className="flex justify-between gap-3 border-b border-line py-2">
              <span className="text-secondary">Added</span>
              <span className="text-primary">+{formatUsdc(ledger.added)}</span>
            </div>
            <div className="flex justify-between gap-3 border-b border-line py-2">
              <span className="text-secondary">Spent after</span>
              <span className="text-primary">{formatUsdc(ledger.spentAfter)}</span>
            </div>
            <div className="flex justify-between gap-3 py-2">
              <span className="text-secondary">Date</span>
              <span className="text-primary">{ledger.date}</span>
            </div>
            <div className="border-t border-line py-2.5">
              <Prov kind="RECORDED" meta={ledger.provenance} />
            </div>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-md border border-dark-outline-variant bg-dark-surface-container-low">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
          <div>
            <h2 className="text-[14px] font-medium text-primary">Pools</h2>
            <p className="mt-0.5 text-[12px] text-secondary">Live liquidity() and recorded snapshot</p>
          </div>
          {poolsUnavailable ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-field border border-line bg-bg px-2 py-1 text-[11px] text-secondary"
              title="All configured Sepolia RPCs failed; the recorded liquidity snapshot is shown"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              Recorded — live RPC unavailable
            </span>
          ) : (
            <Prov kind="LIVE" meta="public RPC fallback pool" />
          )}
        </div>
        <div className="hidden grid-cols-[minmax(0,1.5fr)_72px_minmax(0,1fr)_minmax(0,1fr)] gap-4 border-b border-line px-4 py-2 text-[12px] text-secondary sm:grid">
          <span>Pool</span>
          <span>Fee</span>
          <span>Recorded liquidity</span>
          <span>Live liquidity</span>
        </div>
        {captured.pools.map((pool) => {
          const live = pools[pool.address];
          return (
            <div
              key={pool.address}
              className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1.5fr)_72px_minmax(0,1fr)_minmax(0,1fr)] sm:items-center"
            >
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <p className="truncate font-mono text-[11px] text-primary" title={pool.address}>
                  {pool.address}
                </p>
                <a
                  href={`https://sepolia.etherscan.io/address/${pool.address}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-secondary hover:text-primary hover:underline"
                >
                  Open pool
                  <ExternalLink size={10} strokeWidth={1.5} />
                </a>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-muted sm:hidden">Fee</p>
                <p className="text-[12px] text-primary">{pool.fee}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-muted sm:hidden">Recorded</p>
                <p className="truncate text-[12px] text-secondary" title={pool.liquidity}>
                  {pool.liquidity}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-muted sm:hidden">Live</p>
                {live?.status === "live" ? (
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-passed">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent dot-live" />
                    <span className="truncate">{live.liquidity?.toString()}</span>
                  </span>
                ) : live?.status === "error" ? (
                  <span className="text-[12px] text-blocked" title={live.error}>
                    RPC error
                  </span>
                ) : (
                  <span className="text-[12px] text-muted">Reading…</span>
                )}
              </div>
            </div>
          );
        })}
        <p className="border-t border-line px-4 py-2.5 text-[12px] leading-relaxed text-secondary">
          The swap used the fee-100 pool. Both pools are read directly; no liquidity value is copied
          into a component.
        </p>
      </section>

      <section className="overflow-hidden rounded-md border border-dark-outline-variant bg-dark-surface-container-low">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
          <h2 className="text-[14px] font-medium text-primary">All recorded transactions</h2>
          <span className="text-[12px] text-muted">{allTransactions.length} rows</span>
        </div>
        <TxRows rows={allTransactions} empty="No transactions recorded" />
        <p className="border-t border-line px-4 py-2.5 text-[12px] leading-relaxed text-secondary">
          All links point at Sepolia Etherscan. Raw payload simulation is not a row because it was
          never broadcast; see the enforcement note above.
        </p>
      </section>

      <section className="border-t border-line pt-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[13px] font-medium text-primary">Provenance sources</h2>
          <Prov kind="RECORDED" meta="data/*-evidence.json" />
        </div>
        <div className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {Object.entries(captured.sources).map(([key, source]) => (
            <div key={key} className="min-w-0 border-t border-line pt-2 text-[12px]">
              <p className="break-all font-mono text-[11px] text-primary">{source.sourceFile}</p>
              <p className="mt-0.5 text-muted">capturedAt {source.capturedAt}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11.5px] text-muted">captured.json generatedAt {captured.generatedAt}</p>
      </section>

      <section className="border-t border-line pt-6">
        <h2 className="text-[13px] font-medium text-primary">Honest accounting</h2>
        <ul className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-secondary">
          <li className="flex gap-2.5">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-secondary" />
            Chain simulation and transaction rows are historical Sepolia facts, verified by receipt and explorer link.
          </li>
          <li className="flex gap-2.5">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-secondary" />
            Browser verdicts are computed locally from recorded calldata by the same verifier module used in CI — labelled Simulated, not chain execution.
          </li>
          <li className="flex gap-2.5">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-secondary" />
            Live ENS and pool reads are refreshed from the public RPC; if the RPC is down they are labelled errors and never replaced with recorded data under a Real badge.
          </li>
          <li className="flex gap-2.5">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-secondary" />
            No private key, API key, signing call, or broadcast path exists in this bundle.
          </li>
        </ul>
      </section>
    </div>
  );
}
