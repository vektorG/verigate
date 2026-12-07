import { useState, type ReactNode } from "react";
import {
  Check,
  ExternalLink,
  Fingerprint,
  KeyRound,
  Minus,
  ShieldCheck,
  X,
} from "lucide-react";
import { ccdProvenance } from "../data/ccd-provenance";
import { shortAddress, shortHash } from "../lib/format";
import { CopyButton, Prov } from "./Provenance";
import { Corners } from "./Drafting";

type Scenario = (typeof ccdProvenance.scenarios)[number];

const STEPS: { key: keyof typeof ccdProvenance.primaryAgent.checks; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "card", label: "Card hash" },
  { key: "badge", label: "Badge" },
  { key: "binding", label: "CIS-8 binding" },
];

function SectionHead({ title, aside }: { title: string; aside: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-4">
      <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-primary sm:text-[30px]">
        {title}
      </h2>
      <p className="text-[13px] text-secondary">{aside}</p>
    </div>
  );
}

function BooleanMark({ value }: { value: boolean | null }) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
        <Minus size={12} strokeWidth={2} />
        unknown
      </span>
    );
  }
  return value ? (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-passed">
      <Check size={12} strokeWidth={2.5} />
      true
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-blocked">
      <X size={12} strokeWidth={2.5} />
      false
    </span>
  );
}

function PrimaryPanel() {
  const agent = ccdProvenance.primaryAgent;
  const binding = agent.binding;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <article className="relative min-w-0 rounded-panel border border-line bg-surface">
        <Corners />
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-[12px] text-secondary">Primary agent</p>
            <h3 className="mt-0.5 text-[18px] font-semibold tracking-tight text-primary">
              #{agent.tokenId}
            </h3>
            <p className="mt-0.5 break-all font-mono text-[11px] text-secondary">
              {agent.tokenAddress}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-field border border-passed/30 bg-passed/10 px-2 py-1 text-[11px] text-passed">
              <span className="h-1.5 w-1.5 rounded-full bg-passed" />
              {agent.status}
            </span>
            <Prov kind="RECORDED" meta={ccdProvenance.sources.evidence} />
          </div>
        </div>

        <div className="px-5 py-1.5">
          <Row label="Verified by Concordium">
            <span className="inline-flex items-center gap-1.5 text-[12px] text-passed">
              <ShieldCheck size={13} strokeWidth={1.75} />
              badge_valid
            </span>
          </Row>
          <Row label="Extension conformant">
            <BooleanMark value={agent.badge.extensionConformant} />
          </Row>
          <Row label="Verification present">
            <BooleanMark value={agent.badge.verificationPresent} />
          </Row>
          <Row label="Badge issues">
            <span className="text-[12px] text-primary">
              {agent.badge.issues.length} issues
            </span>
          </Row>
          <Row label="Concordium owner">
            <span className="flex items-center gap-1.5">
              <span className="break-all font-mono text-[11px] text-primary" title={agent.ownerAccount}>
                {shortAddress(agent.ownerAccount)}
              </span>
              <CopyButton value={agent.ownerAccount} />
            </span>
          </Row>
          <Row label="Card URI">
            <a
              href={agent.card.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 text-[12px] text-primary hover:text-accent"
            >
              <span className="break-all font-mono text-[11px]">v2.json</span>
              <ExternalLink size={10} strokeWidth={1.5} />
            </a>
          </Row>
          <Row label="Card SHA-256">
            <span className="flex items-center gap-1.5">
              <span className="break-all font-mono text-[10.5px] text-primary" title={agent.card.sha256}>
                {shortHash(agent.card.sha256)}
              </span>
              <span className="text-[11px] text-passed">match</span>
              <CopyButton value={agent.card.sha256} />
            </span>
          </Row>
          <Row label="Card bytes / CAIP">
            <span className="text-[12px] text-primary">
              {agent.card.bytes} bytes · {agent.card.caipCheck}
            </span>
          </Row>
        </div>
      </article>

      <article className="relative min-w-0 rounded-panel border border-line bg-surface">
        <Corners />
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound size={15} strokeWidth={1.5} className="text-secondary" />
            <div>
              <h3 className="text-[14px] font-medium text-primary">CIS-8 binding</h3>
              <p className="mt-0.5 text-[12px] text-secondary">
                {binding.namespace} · {binding.keyType}
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-passed">
            <span className="h-1.5 w-1.5 rounded-full bg-passed" />
            {binding.status}
          </span>
        </div>

        <div className="px-5 py-1.5">
          <Row label="EVM signer (AGENT_A)">
            <span className="flex items-center gap-1.5">
              <span className="break-all font-mono text-[11px] text-primary" title={binding.signingEvmAddress}>
                {shortAddress(binding.signingEvmAddress)}
              </span>
              <CopyButton value={binding.signingEvmAddress} />
            </span>
          </Row>
          <Row label="CIS-8 owner">
            <span className="flex items-center gap-1.5">
              <span className="break-all font-mono text-[11px] text-primary" title={binding.ownerAccount}>
                {shortAddress(binding.ownerAccount)}
              </span>
              <CopyButton value={binding.ownerAccount} />
            </span>
          </Row>
          <Row label="External reference">
            <span className="text-[12px] text-primary">
              token #{binding.externalReferenceTokenId}
            </span>
          </Row>
          <Row label="Public key">
            <span className="flex items-center gap-1.5">
              <span className="break-all font-mono text-[10.5px] text-primary" title={binding.publicKeyHex}>
                {binding.publicKeyHex.slice(0, 18)}…{binding.publicKeyHex.slice(-10)}
              </span>
              <CopyButton value={binding.publicKeyHex} />
            </span>
          </Row>
          <Row label="Canonical SHA-256">
            <span className="flex items-center gap-1.5">
              <span className="break-all font-mono text-[10.5px] text-primary" title={binding.canonicalSha256}>
                {shortHash(binding.canonicalSha256)}
              </span>
              <CopyButton value={binding.canonicalSha256} />
            </span>
          </Row>
          <Row label="Contracts">
            <span className="font-mono text-[11px] text-primary">
              CIS-8004 {ccdProvenance.network.cis8004Label} · CIS-8 {ccdProvenance.network.cis8Label}
            </span>
          </Row>
        </div>

        <div className="border-t border-line px-5 py-3">
          <div className="flex items-start gap-2">
            <Fingerprint size={13} strokeWidth={1.5} className="mt-[2px] shrink-0 text-muted" />
            <p className="min-w-0 text-[11.5px] leading-relaxed text-secondary">
              The EVM key is proven by the CIS-8 external-key binding.{" "}
              <span className="font-mono text-[10.5px]">setAgentWallet</span> is not used because it
              requires a Base58 Concordium account and an ed25519 proof.
            </p>
          </div>
        </div>
      </article>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[154px_minmax(0,1fr)] gap-3 border-b border-line py-2.5 last:border-0">
      <span className="text-[12px] leading-5 text-secondary">{label}</span>
      <div className="min-w-0 text-[12px] leading-5">{children}</div>
    </div>
  );
}

function ScenarioPipeline({ scenario }: { scenario: Scenario }) {
  const checks = scenario.checks;
  const firstFailure = STEPS.findIndex((step) => !checks[step.key]);
  return (
    <div className="grid gap-2 sm:grid-cols-4">
      {STEPS.map((step, index) => {
        const passed = checks[step.key];
        const skipped = firstFailure >= 0 && index > firstFailure;
        const tone = passed
          ? "text-passed"
          : skipped
            ? "text-muted"
            : "text-blocked";
        return (
          <div key={step.key} className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                  passed
                    ? "border-passed/50 bg-passed/10 text-passed"
                    : skipped
                      ? "border-line bg-surface-2 text-muted"
                      : "border-blocked/50 bg-blocked/10 text-blocked"
                }`}
              >
                {passed ? (
                  <Check size={12} strokeWidth={2.5} />
                ) : skipped ? (
                  <Minus size={12} strokeWidth={2.5} />
                ) : (
                  <X size={12} strokeWidth={2.5} />
                )}
              </span>
              {index < STEPS.length - 1 ? (
                <span className="hidden h-px flex-1 bg-line sm:block" aria-hidden />
              ) : null}
            </div>
            <p className="mt-2 text-[12px] text-primary">{step.label}</p>
            <p className={`text-[11px] ${tone}`}>
              {passed ? "pass" : skipped ? "skipped" : "blocked"}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function ScenarioPanel({ scenario }: { scenario: Scenario }) {
  const revokeTx = "revokeTx" in scenario ? scenario.revokeTx : undefined;
  return (
    <div className="relative min-w-0 rounded-panel border border-line bg-surface">
      <Corners />
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <p className="text-[12px] text-secondary">{scenario.agentLabel}</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span
              className={`text-[24px] font-semibold leading-none tracking-[-0.02em] ${
                scenario.allowed ? "text-passed" : "text-blocked"
              }`}
            >
              {scenario.code}
            </span>
            <span className="text-[12px] text-secondary">
              agent #{scenario.tokenId}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-field border border-line bg-bg px-2 py-1 text-[11px] text-secondary">
            Signing calls: <span className="text-primary">{scenario.signingCalls}</span>
          </span>
          <Prov kind="RECORDED" meta={ccdProvenance.sources.evidence} />
        </div>
      </div>

      <div className="space-y-5 p-5">
        <ScenarioPipeline scenario={scenario} />

        <div className="grid gap-4 border-t border-line pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="text-[12px] text-secondary">Reasons</p>
            {scenario.reasons.length === 0 ? (
              <p className="mt-1.5 text-[12.5px] text-passed">
                All four checks passed. Proceeding to the calldata verifier.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1.5">
                {scenario.reasons.map((reason) => (
                  <li key={reason} className="flex gap-2 text-[12px] leading-relaxed text-secondary">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-blocked" />
                    <span className="break-words font-mono text-[11px]">{reason}</span>
                  </li>
                ))}
              </ul>
            )}
            {scenario.allowed ? (
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                The authorization decision is recorded in the Article 12 journal below.
              </p>
            ) : (
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                The gate stops before swap verification, so the signing callback is never called.
              </p>
            )}
          </div>

          <div className="min-w-0 rounded-field border border-line bg-bg p-3">
            <p className="text-[12px] text-secondary">Snapshot</p>
            <div className="mt-2 space-y-1 text-[11.5px]">
              <SnapshotRow label="Status" value={scenario.snapshot.status} />
              <SnapshotRow
                label="EVM key"
                value={shortAddress(scenario.signingEvmAddress)}
                mono
              />
              <SnapshotRow
                label="Card hash"
                value={
                  scenario.snapshot.cardMatch === null
                    ? "not read"
                    : scenario.snapshot.cardMatch
                      ? "match"
                      : "mismatch"
                }
              />
              <SnapshotRow
                label="Key owner"
                value={
                  scenario.snapshot.keyOwner === null
                    ? "null"
                    : shortAddress(scenario.snapshot.keyOwner)
                }
                mono={scenario.snapshot.keyOwner !== null}
              />
              <SnapshotRow
                label="External ref"
                value={
                  scenario.snapshot.externalReferenceTokenId === null
                    ? "null"
                    : `#${scenario.snapshot.externalReferenceTokenId}`
                }
              />
            </div>
            {revokeTx !== undefined ? (
              <a
                href={revokeTx.ccdscanUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1 break-all border-t border-line pt-2.5 font-mono text-[11px] text-blocked hover:underline"
              >
                revoke tx {shortHash(revokeTx.hash)}
                <ExternalLink size={10} strokeWidth={1.5} className="shrink-0" />
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function SnapshotRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-1 last:border-0">
      <span className="shrink-0 text-muted">{label}</span>
      <span className={`min-w-0 truncate text-primary ${mono ? "font-mono text-[10.5px]" : ""}`} title={value}>
        {value}
      </span>
    </div>
  );
}

export function IdentityGate() {
  const [selected, setSelected] = useState(ccdProvenance.scenarios[0]?.id ?? "authorized");
  const scenario =
    ccdProvenance.scenarios.find((item) => item.id === selected) ??
    ccdProvenance.scenarios[0];

  if (scenario === undefined) return null;

  return (
    <div className="space-y-10">
      <SectionHead
        title="Identity Gate"
        aside="Concordium accountability plane · mandatory before signing"
      />

      <PrimaryPanel />

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[14px] font-medium text-primary">Scenario switcher</h3>
          <p className="text-[12px] text-muted">Three live-backed decisions from the recorded gate run</p>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {ccdProvenance.scenarios.map((item) => {
            const active = item.id === selected;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected(item.id)}
                aria-pressed={active}
                className={`flex min-h-[64px] flex-col items-start justify-center gap-1 rounded-control border px-3.5 py-2.5 text-left transition-colors ${
                  active
                    ? item.allowed
                      ? "border-accent/50 bg-accent/10"
                      : "border-red-500/40 bg-red-500/[0.06]"
                    : "border-line bg-surface hover:border-accent/35 hover:bg-surface-2"
                }`}
              >
                <span className="text-[12.5px] text-primary">{item.title}</span>
                <span className="font-mono text-[10.5px] text-muted">{item.agentLabel}</span>
                <span
                  className={`font-mono text-[10.5px] ${
                    item.allowed ? "text-passed" : "text-blocked"
                  }`}
                >
                  {item.code}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <ScenarioPanel key={scenario.id} scenario={scenario} />
    </div>
  );
}
