import { useState } from "react";
import { ccdProvenance } from "../data/ccd-provenance";
import { shortAddress } from "../lib/format";

const STEPS: { key: keyof (typeof ccdProvenance.scenarios)[number]["checks"]; label: string }[] = [
  { key: "active", label: "Active status" },
  { key: "card", label: "Card hash" },
  { key: "badge", label: "Concordium badge" },
  { key: "binding", label: "CIS-8 binding" },
];

type Scenario = (typeof ccdProvenance.scenarios)[number];

function toneFor(code: string): { text: string; border: string; dot: string } {
  if (code === "IDENTITY_VERIFIED") {
    return { text: "text-live-emerald", border: "border-live-emerald", dot: "bg-live-emerald" };
  }
  if (code === "KEY_NOT_BOUND") {
    return { text: "text-warning-amber", border: "border-warning-amber", dot: "bg-warning-amber" };
  }
  return { text: "text-danger-rose", border: "border-danger-rose", dot: "bg-danger-rose" };
}

function tabLabel(scenario: Scenario): string {
  return scenario.id === "revoked" ? `Revoked #${scenario.tokenId}` : scenario.title;
}

function shortCaip(caip: string): string {
  return `${caip.slice(0, 12)}…${caip.slice(-6)}`;
}

export function Hero() {
  const agent = ccdProvenance.primaryAgent;
  const [selected, setSelected] = useState(ccdProvenance.scenarios[0]?.id ?? "authorized");
  const scenario =
    ccdProvenance.scenarios.find((item) => item.id === selected) ?? ccdProvenance.scenarios[0];
  if (scenario === undefined) return null;

  const tone = toneFor(scenario.code);
  const firstFailure = STEPS.findIndex((step) => !scenario.checks[step.key]);
  const reason =
    scenario.reasons.length > 0
      ? scenario.reasons[0]
      : "All four checks passed. Proceeding to the MandateFleet calldata verifier.";

  const kpis: { label: string; value: string; tone?: string }[] = [
    { label: "Active agent", value: `#${agent.tokenId}`, tone: "text-live-emerald" },
    { label: "Concordium txs", value: `${ccdProvenance.transactions.length}` },
    { label: "Decoder parity", value: "264/264" },
    { label: "Signing calls", value: "0" },
  ];

  return (
    <section id="top" className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      <div className="flex min-w-0 flex-col gap-6 lg:col-span-5">
        <div className="inline-flex items-center gap-2 self-start rounded-sm border border-dark-outline-variant bg-dark-surface-container-low px-3 py-1">
          <span
            className="inline-block h-2 w-2 rounded-full bg-live-emerald"
            role="status"
            aria-label="Dual-plane active"
          />
          <span className="font-mono text-mono-sm text-dark-on-surface-variant">
            CONCORDIUM IDENTITY · SEPOLIA EXECUTION
          </span>
        </div>

        <h1 className="max-w-[22ch] text-balance font-display text-display-lg-mobile text-dark-on-surface md:text-display-lg">
          No EVM signature without a live{" "}
          <span className="text-accent">Concordium identity</span>.
        </h1>

        <p className="max-w-prose text-pretty font-body text-body-lg text-dark-on-surface-variant">
          VeriGate checks the agent’s Concordium identity — Active status, card hash, badge, and
          CIS-8 key binding — before the inherited MandateFleet calldata verifier lets a Sepolia
          swap reach a signer.
        </p>

        <div className="flex flex-wrap items-center gap-4">
          <a
            href="#identity-gate"
            className="inline-flex items-center justify-center gap-2 rounded bg-dark-primary-container px-6 py-3 font-label text-label-lg text-dark-on-primary-container transition-colors duration-state-change ease-state-change hover:bg-accent"
          >
            Inspect Identity Gate
          </a>
          <a
            href="#calldata-guardrail"
            className="inline-flex items-center justify-center gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-low px-6 py-3 font-label text-label-lg text-dark-on-surface transition-colors duration-state-change ease-state-change hover:border-dark-outline hover:bg-dark-surface-container"
          >
            Replay 9 Attacks
          </a>
        </div>

        <div className="grid grid-cols-2 gap-4 border-t border-dark-outline-variant pt-4 sm:grid-cols-4">
          {kpis.map((stat) => (
            <div key={stat.label} className="flex min-w-0 flex-col gap-1">
              <span className="font-headline text-headline-md tabular-nums text-dark-on-surface">
                {stat.value}
              </span>
              <span className={`font-label text-label-sm ${stat.tone ?? "text-dark-on-surface-variant"}`}>
                {stat.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="min-w-0 lg:col-span-7">
        <div className="overflow-hidden rounded-md border border-dark-outline-variant bg-dark-surface-container-low">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dark-outline-variant bg-dark-surface-container px-6 py-3">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-live-emerald" aria-hidden="true" />
              <span className="font-mono text-mono-sm text-dark-primary">
                GATE SNAPSHOT • {shortCaip(ccdProvenance.network.caipPrefix)}
              </span>
            </div>
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 rounded-sm border bg-dark-surface-container-lowest px-2.5 py-0.5 font-mono text-mono-sm ${tone.border} ${tone.text}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
              {scenario.code}
            </span>
          </div>

          <div className="grid grid-cols-1 border-b border-dark-outline-variant bg-dark-surface-container-lowest sm:grid-cols-3">
            <div className="flex flex-col gap-1 border-b border-dark-outline-variant px-6 py-3 sm:border-b-0 sm:border-r">
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">IDENTITY</span>
              <span className="font-mono text-mono-md text-dark-on-surface">
                {ccdProvenance.network.nameLabel}
              </span>
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                CIS-8004 {ccdProvenance.network.cis8004Label}
              </span>
            </div>
            <div className="flex flex-col gap-1 border-b border-dark-outline-variant px-6 py-3 sm:border-b-0 sm:border-r">
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">BINDING</span>
              <span className="font-mono text-mono-md text-dark-on-surface">
                {agent.binding.namespace}
              </span>
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                {agent.binding.keyType}
              </span>
            </div>
            <div className="flex flex-col gap-1 px-6 py-3">
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">EXECUTION</span>
              <span className="font-mono text-mono-md text-dark-on-surface">Sepolia 11155111</span>
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                MandateFleet guardrail
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                {scenario.agentLabel.toUpperCase()} · {scenario.tokenAddress}
              </span>
              <div role="tablist" aria-label="Recorded gate scenarios">
                <div className="inline-flex items-center gap-1 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-1">
                  {ccdProvenance.scenarios.map((item) => {
                    const active = item.id === selected;
                    return (
                      <button
                        key={item.id}
                        role="tab"
                        type="button"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setSelected(item.id)}
                        className={`rounded-sm px-2.5 py-1 font-label text-label-sm transition-colors duration-state-change ${
                          active
                            ? "bg-dark-surface-container-high text-dark-on-surface"
                            : "text-dark-on-surface-variant hover:text-dark-on-surface"
                        }`}
                      >
                        {tabLabel(item)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {STEPS.map((step, index) => {
                const passed = scenario.checks[step.key];
                const skipped = !passed && firstFailure >= 0 && index > firstFailure;
                const status = passed ? "PASS" : skipped ? "SKIPPED" : "FAIL";
                const statusTone = passed
                  ? "text-live-emerald"
                  : skipped
                    ? "text-dark-outline"
                    : "text-danger-rose";
                return (
                  <div
                    key={step.key}
                    className="flex items-center justify-between rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-4 py-3"
                  >
                    <span className="font-label text-label-lg text-dark-on-surface">{step.label}</span>
                    <span className={`font-mono text-mono-sm ${statusTone}`}>{status}</span>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4">
              <p className="min-w-0 text-body-md text-dark-on-surface-variant">{reason}</p>
              <span className="shrink-0 font-mono text-mono-sm text-dark-primary">
                {shortAddress(scenario.signingEvmAddress)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-dark-outline-variant bg-dark-surface-container-lowest px-6 py-2.5">
            <span className="font-mono text-mono-sm text-dark-on-surface-variant">
              FAIL-CLOSED: SWAP VERIFICATION BLOCKED ON IDENTITY FAILURE
            </span>
            <span className="font-mono text-mono-sm tabular-nums text-dark-primary">
              SIGNING CALLS: {scenario.signingCalls}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
