import { Check } from "lucide-react";
import { ccdProvenance } from "../data/ccd-provenance";
import { Corners } from "./Drafting";

const CHECK_LABELS: { key: keyof typeof ccdProvenance.primaryAgent.checks; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "card", label: "Card hash" },
  { key: "badge", label: "Badge" },
  { key: "binding", label: "CIS-8 binding" },
];

export function Hero() {
  const agent = ccdProvenance.primaryAgent;
  const kpis: { label: string; value: string; badge?: string }[] = [
    { label: "Primary agent", value: `#${agent.tokenId}`, badge: agent.status },
    { label: "Live Concordium txs", value: `${ccdProvenance.transactions.length}` },
    { label: "Decoder parity", value: "264/264" },
    { label: "Signing calls on block", value: "0" },
  ];

  return (
    <section id="top" className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
      <div className="min-w-0">
        <p className="text-[13px] text-secondary">
          Concordium identity plane · Sepolia execution plane
        </p>
        <h1 className="mt-4 max-w-[20ch] text-[clamp(40px,5.6vw,60px)] font-semibold leading-[1.02] tracking-[-0.03em] text-primary">
          No EVM signature without a live Concordium identity.
        </h1>
        <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-secondary">
          VeriGate checks the agent&rsquo;s Concordium identity — Active status, card hash, badge,
          and CIS-8 key binding — before the inherited MandateFleet calldata verifier lets a
          Sepolia swap reach a signer.
        </p>
        <div className="mt-10 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-4 sm:divide-x sm:divide-line">
          {kpis.map((stat, index) => (
            <div key={stat.label} className={`min-w-0 ${index > 0 ? "sm:pl-4" : ""}`}>
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                <p className="whitespace-nowrap text-2xl font-semibold leading-none tracking-[-0.02em] text-primary tabular-nums sm:text-3xl">
                  {stat.value}
                </p>
                {stat.badge !== undefined ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-passed/30 bg-passed/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-passed">
                    <span className="h-1 w-1 rounded-full bg-passed" />
                    {stat.badge}
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-[11.5px] leading-snug text-secondary">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="relative min-w-0 rounded-panel border border-line bg-surface">
        <Corners />
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <p className="text-[12px] text-secondary">Gate snapshot</p>
            <p className="mt-0.5 font-mono text-[11px] text-muted">
              {ccdProvenance.network.caipPrefix}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[12px] text-passed">
            <span className="h-1.5 w-1.5 rounded-full bg-passed" />
            IDENTITY_VERIFIED
          </span>
        </div>

        <div className="grid gap-0 sm:grid-cols-3 sm:divide-x sm:divide-line">
          <div className="min-w-0 p-4">
            <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Identity</p>
            <p className="mt-1.5 text-[13px] text-primary">Concordium TestNet</p>
            <p className="mt-1 font-mono text-[11px] text-secondary">
              CIS-8004 {ccdProvenance.network.cis8004Label}
            </p>
          </div>
          <div className="min-w-0 border-t border-line p-4 sm:border-t-0">
            <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Binding</p>
            <p className="mt-1.5 text-[13px] text-primary">{agent.binding.namespace}</p>
            <p className="mt-1 font-mono text-[11px] text-secondary">{agent.binding.keyType}</p>
          </div>
          <div className="min-w-0 border-t border-line p-4 sm:border-t-0">
            <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Execution</p>
            <p className="mt-1.5 text-[13px] text-primary">Sepolia 11155111</p>
            <p className="mt-1 font-mono text-[11px] text-secondary">MandateFleet guardrail</p>
          </div>
        </div>

        <div className="border-t border-line p-4">
          <p className="text-[11px] text-muted">
            Agent #{agent.tokenId} · {agent.tokenAddress}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {CHECK_LABELS.map((check) => {
              const passed = agent.checks[check.key];
              return (
                <div
                  key={check.key}
                  className="flex items-center gap-2 rounded-field border border-line bg-bg px-2.5 py-2 text-[12px]"
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full ${
                      passed ? "bg-passed/15 text-passed" : "bg-blocked/15 text-blocked"
                    }`}
                  >
                    <Check size={10} strokeWidth={2.5} />
                  </span>
                  <span className="text-secondary">{check.label}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
            The identity gate runs first. On failure, swap verification never starts and zero
            signing calls are made.
          </p>
        </div>
      </div>
    </section>
  );
}
