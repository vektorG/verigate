import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronDown,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { decodeAbiParameters, type Hex } from "viem";
import { captured, type EnsName } from "../lib/captured";
import { readLiveName, type LiveNameRead } from "../lib/ens";
import { shortAddress, shortHash } from "../lib/format";
import { CopyButton, Prov } from "./Provenance";
import { Corners } from "./Drafting";

type Status = "reading" | "live" | "error";

function valueOrDash(value: string | undefined): string {
  return value === undefined || value.length === 0 ? "—" : value;
}

function RecordRow({
  label,
  value,
  href,
  mono = false,
  children,
}: {
  label: string;
  value?: string;
  href?: string;
  mono?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[142px_minmax(0,1fr)] gap-3 border-b border-line py-2.5 last:border-0">
      <span className="text-[12px] leading-5 text-secondary">{label}</span>
      <div className={`min-w-0 text-[12px] leading-5 ${mono ? "font-mono" : ""}`}>
        {href !== undefined ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex max-w-full items-start gap-1 text-primary hover:text-accent"
          >
            <span className="break-all">{value ?? href}</span>
            <ExternalLink size={10} strokeWidth={1.5} className="mt-1 shrink-0" />
          </a>
        ) : (
          <span className="break-all text-primary">{valueOrDash(value)}</span>
        )}
        {children}
      </div>
    </div>
  );
}

function ConsentProof({ proof }: { proof?: Hex }) {
  if (proof === undefined) return <span className="text-muted">not read</span>;
  try {
    const [expiresAt, signature] = decodeAbiParameters(
      [{ type: "uint64" }, { type: "bytes" }],
      proof,
    );
    return (
      <span className="block space-y-0.5">
        <span className="block text-primary">
          expires {new Date(Number(expiresAt) * 1000).toISOString().replace(".000Z", "Z")}
        </span>
        <span className="block break-all font-mono text-[11px] text-muted">
          {shortHash(signature as string)} · {((signature as string).length - 2) / 2} bytes
        </span>
      </span>
    );
  } catch {
    return <span className="break-all font-mono text-[11px] text-muted">{proof}</span>;
  }
}

function NameCard({
  recorded,
  live,
  onRefresh,
  refreshing,
}: {
  recorded: EnsName;
  live: LiveNameRead | undefined;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const status: Status = live?.status ?? "reading";
  const liveUnavailable = status === "error";
  // On RPC failure show the recorded snapshot, but only behind an explicit
  // RECORDED badge; recorded values are never presented as live.
  const text = liveUnavailable ? recorded.records.text : live?.text ?? {};
  const data = (liveUnavailable
    ? recorded.records.data
    : live?.data ?? {}) as Record<string, Hex>;
  const resolvedAddress = live?.resolvedAddress ?? (liveUnavailable ? recorded.address : undefined);
  const resolver = live?.resolver ?? (liveUnavailable ? recorded.resolver : undefined);
  const decodedAgent =
    live?.decoded.agentAddress ?? (liveUnavailable ? recorded.address : undefined);
  const registryOwner =
    live?.agentRegistryOwner ?? (liveUnavailable ? captured.ens.agentRegistry.owner : undefined);
  const registrationKey = Object.keys(recorded.records.text).find((key) =>
    key.startsWith("agent-registration["),
  );
  const registrationValue = registrationKey !== undefined ? text[registrationKey] : undefined;
  const accountsKey = Object.keys(recorded.records.data).find((key) =>
    /^accounts\[11155111\]$/.test(key),
  );
  const proofKey = Object.keys(recorded.records.data).find((key) =>
    /^accounts\[11155111\]\[0x/.test(key),
  );
  const paymentKey = Object.keys(recorded.records.data).find(
    (key) => key === "payment-preference",
  );

  return (
    <article className="overflow-hidden rounded-panel border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold tracking-tight text-primary">{recorded.name}</h2>
          <p className="mt-0.5 truncate font-mono text-[11px] text-secondary">
            {recorded.label} · token {recorded.labelhash.slice(0, 10)}…
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          {status === "live" ? (
            <Prov kind="LIVE" meta="public RPC fallback pool" />
          ) : status === "error" ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-field border border-line bg-bg px-2 py-1 text-[11px] text-secondary"
              title="All configured Sepolia RPCs failed; the recorded snapshot is shown"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              Recorded — live RPC unavailable
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-muted" />
              Reading
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            title="Re-read every record from Sepolia"
            className="rounded-field p-1 text-muted transition-colors hover:text-primary disabled:opacity-40"
          >
            <RefreshCw size={12} strokeWidth={1.5} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <div className="px-4 py-1.5">
        <RecordRow
          label="Address"
          mono
          value={resolvedAddress ?? (status === "reading" ? "reading…" : "—")}
          href={resolvedAddress ? `https://sepolia.etherscan.io/address/${resolvedAddress}` : undefined}
        />
        <RecordRow
          label="Resolver"
          mono
          value={resolver ?? (status === "reading" ? "reading…" : "—")}
          href={resolver ? `https://sepolia.etherscan.io/address/${resolver}` : undefined}
        />
        <RecordRow
          label="agent-context"
          value={text["agent-context"] !== undefined ? "ENSIP-26 text record" : status === "live" ? "missing" : "reading…"}
        >
          {text["agent-context"] !== undefined ? (
            <details className="group mt-1">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[12px] text-secondary transition-colors hover:text-primary">
                Show JSON
                <ChevronDown size={11} strokeWidth={1.75} className="transition-transform group-open:rotate-180" />
              </summary>
              <pre className="mt-1.5 whitespace-pre-wrap break-all rounded-field border border-line bg-bg p-2.5 font-mono text-[10px] leading-relaxed text-secondary">
                {text["agent-context"]}
              </pre>
            </details>
          ) : null}
        </RecordRow>
        <RecordRow
          label="Endpoint (web)"
          value={text["agent-endpoint[web]"] ?? "reading…"}
          href={text["agent-endpoint[web]"]}
        />
        <RecordRow
          label="ENSIP-25"
          value={
            registrationKey !== undefined
              ? `${registrationValue ?? "reading…"} · ${registrationKey}`
              : "no key"
          }
        />
        <RecordRow
          label="ENSIP-28"
          mono
          value={
            accountsKey !== undefined
              ? decodedAgent ?? (data[accountsKey] ?? "reading…")
              : "no key"
          }
        >
          {proofKey !== undefined ? (
            <span className="mt-1.5 block border-t border-line pt-1.5">
              <span className="mb-1 block text-[12px] text-secondary">Consent proof</span>
              <ConsentProof proof={data[proofKey]} />
            </span>
          ) : null}
        </RecordRow>
        <RecordRow
          label="ENSIP-31"
          value={
            live?.decoded.paymentPreference !== undefined
              ? live.decoded.paymentPreference
                  .map((entry) => `${entry.chainId}:${entry.address ? shortAddress(entry.address) : "native"}`)
                  .join(" · ")
              : paymentKey !== undefined
                ? data[paymentKey] ?? "reading…"
                : "no key"
          }
        />
        <RecordRow
          label="Registry owner"
          mono
          value={
            registryOwner ??
            (status === "error" ? "unavailable" : "reading…")
          }
          href={
            registryOwner
              ? `https://sepolia.etherscan.io/address/${registryOwner}`
              : undefined
          }
        >
          {registryOwner !== undefined ? (
            <span className="ml-1.5 inline-block whitespace-nowrap text-secondary">
              · agentId {recorded.name.includes("alpha") ? "1" : "2"}
            </span>
          ) : null}
        </RecordRow>
      </div>

      {status === "error" ? (
        <div className="border-t border-line bg-blocked/[0.06] px-4 py-3">
          <p className="break-words font-mono text-[11px] leading-relaxed text-blocked">{live?.error}</p>
          <p className="mt-1 text-[11px] text-muted">
            All RPC fallbacks failed. The recorded snapshot is shown above with the Recorded badge;
            nothing is relabelled as live.
          </p>
        </div>
      ) : null}
    </article>
  );
}

function PhasePanel() {
  const a = captured.ens.phaseA;
  const b = captured.ens.phaseB;
  return (
    <section className="relative rounded-panel border border-line bg-surface">
      <Corners />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
        <div>
          <h2 className="text-[14px] font-medium text-primary">Role isolation · two live receipts</h2>
          <p className="mt-0.5 text-[12px] text-secondary">Same agent key, two resolver topologies</p>
        </div>
        <Prov kind="RECORDED" meta={a.provenance} />
      </div>
      <div className="grid md:grid-cols-2 md:divide-x md:divide-line">
        <div className="p-4">
          <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-passed">
            <span className="h-1.5 w-1.5 rounded-full bg-passed" />
            Phase A · write succeeds
          </p>
          <p className="mt-2 text-[12.5px] leading-relaxed text-secondary">{a.description}</p>
          <div className="mt-3 space-y-1 text-[12px]">
            <span className="flex items-center gap-1.5">
              <a
                href={a.succeedTx.explorer}
                target="_blank"
                rel="noreferrer"
                title={a.succeedTx.hash}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-passed hover:underline"
              >
                {shortHash(a.succeedTx.hash)}
                <ExternalLink size={10} strokeWidth={1.5} />
              </a>
              <CopyButton value={a.succeedTx.hash} />
            </span>
            <p className="text-muted">
              block {a.succeedTx.block} · {a.succeedTx.status}
            </p>
          </div>
          <p className="mt-3 rounded-field border border-line bg-bg px-2.5 py-1.5 text-[11.5px] leading-relaxed text-secondary">
            Shared resolver grant → setter role scoped to BETA
          </p>
        </div>
        <div className="border-t border-line p-4 md:border-t-0">
          <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-blocked">
            <span className="h-1.5 w-1.5 rounded-full bg-blocked" />
            Phase B · write reverts
          </p>
          <p className="mt-2 text-[12.5px] leading-relaxed text-secondary">{b.description}</p>
          <div className="mt-3 space-y-1 text-[12px]">
            <span className="flex items-center gap-1.5">
              <a
                href={b.revertTx.explorer}
                target="_blank"
                rel="noreferrer"
                title={b.revertTx.hash}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-blocked hover:underline"
              >
                {shortHash(b.revertTx.hash)}
                <ExternalLink size={10} strokeWidth={1.5} />
              </a>
              <CopyButton value={b.revertTx.hash} />
            </span>
            <p className="text-muted">
              block {b.revertTx.block} · {b.revertTx.status}
            </p>
          </div>
          <p className="hatch-blocked mt-3 break-all rounded-field border border-blocked/30 bg-blocked/[0.06] px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-blocked">
            {b.revertError}
          </p>
          <p className="mt-2 text-[12px] text-secondary">
            Beta endpoint after revert: <span className="text-primary">{b.betaValueAfter}</span>
          </p>
        </div>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[12px] leading-relaxed text-secondary">
        Failure is isolated: Phase B reverts before touching BETA, so the recorded endpoint is
        byte-identical before and after the failed transaction.
      </p>
    </section>
  );
}

const ENSIPS = [
  {
    title: "ENSIP-25",
    body: "agent-registration[<erc7930 registry>][<agentId>] binds a name to a registry token, not just an address.",
  },
  {
    title: "ENSIP-28",
    body: "accounts[11155111] publishes a chain-scoped address plus a signed consent proof with an expiry.",
  },
  {
    title: "ENSIP-31",
    body: "payment-preference concatenates ERC-7930 entries, decoded into chain id and token address in the browser.",
  },
];

export function Fleet() {
  const [reads, setReads] = useState<Record<string, LiveNameRead>>({});
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    const [alpha, beta] = await Promise.all([
      readLiveName({
        name: captured.ens.names[0]?.name ?? "mfleet-alpha.eth",
        agentId: "1",
        ...(captured.ens.names[0]?.resolver !== undefined
          ? { resolverHint: captured.ens.names[0].resolver }
          : {}),
      }),
      readLiveName({
        name: captured.ens.names[1]?.name ?? "mfleet-beta.eth",
        agentId: "2",
        ...(captured.ens.names[1]?.resolver !== undefined
          ? { resolverHint: captured.ens.names[1].resolver }
          : {}),
      }),
    ]);
    setReads({ alpha, beta });
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <div className="space-y-24">
      <section className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <p className="text-[13px] text-secondary">ENS identity on Sepolia</p>
          <h1 className="mt-4 max-w-[22ch] text-[clamp(40px,5.6vw,60px)] font-semibold leading-[1.02] tracking-[-0.03em] text-primary">
            Two agents, one registry, live records.
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-secondary">
            Each name resolves through its own resolver. Every value on this tab is read from
            Sepolia each time you load or refresh — the recorded snapshot is only a fallback for
            offline inspection.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[12.5px] text-secondary transition-colors hover:border-accent/40 hover:text-primary disabled:opacity-50"
          >
            <RefreshCw size={12} strokeWidth={1.75} className={refreshing ? "animate-spin" : ""} />
            {refreshing ? "Re-reading…" : "Re-read all records"}
          </button>
          <a
            href={`https://sepolia.app.ens.domains/${captured.ens.names[0]?.name ?? ""}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[12.5px] text-secondary transition-colors hover:border-accent/40 hover:text-primary"
          >
            <BookOpen size={12} strokeWidth={1.75} />
            ENS app
            <ExternalLink size={10} strokeWidth={1.5} />
          </a>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        {captured.ens.names.map((name, index) => (
          <NameCard
            key={name.name}
            recorded={name}
            live={reads[index === 0 ? "alpha" : "beta"]}
            onRefresh={() => void loadAll()}
            refreshing={refreshing}
          />
        ))}
      </section>

      <section className="border-t border-line pt-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-[14px] font-medium text-primary">AgentRegistry</h2>
          <a
            href={`https://sepolia.etherscan.io/address/${captured.ens.agentRegistry.address}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 break-all font-mono text-[11px] text-secondary hover:text-primary hover:underline"
          >
            {captured.ens.agentRegistry.address}
            <ExternalLink size={10} strokeWidth={1.5} />
          </a>
          <Prov kind="RECORDED" meta={captured.ens.agentRegistry.provenance} />
        </div>
        <div className="mt-3 grid gap-x-6 sm:grid-cols-2">
          {captured.ens.names.map((name) => {
            const key = name.name.includes("alpha") ? "alpha" : "beta";
            const agent = captured.ens.agentRegistry.agents[key];
            return (
              <div
                key={name.name}
                className="flex items-center justify-between gap-3 border-t border-line py-2 text-[12px]"
              >
                <span className="text-secondary">ownerOf({agent?.agentId ?? "?"})</span>
                <span className="min-w-0 truncate font-mono text-[11px] text-primary">
                  {reads[key]?.agentRegistryOwner ?? agent?.address ?? "—"}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <PhasePanel />

      <section className="grid border-t border-line pt-6 sm:grid-cols-3 sm:divide-x sm:divide-line">
        {ENSIPS.map((item) => (
          <div key={item.title} className="border-b border-line p-4 last:border-b-0 sm:border-b-0">
            <h2 className="text-[13px] font-medium text-primary">{item.title}</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-secondary">{item.body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
