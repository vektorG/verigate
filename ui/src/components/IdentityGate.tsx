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

type Scenario = (typeof ccdProvenance.scenarios)[number];

const STEPS: { key: keyof typeof ccdProvenance.primaryAgent.checks; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "card", label: "Card hash" },
  { key: "badge", label: "Badge" },
  { key: "binding", label: "CIS-8 binding" },
];

function SectionHead({ title, aside, right }: { title: string; aside: string; right: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-headline text-headline-lg-mobile text-dark-on-surface md:text-headline-lg">
          {title}
        </h2>
        <p className="font-body text-body-lg text-dark-on-surface-variant">{aside}</p>
      </div>
      <span className="font-mono text-mono-sm text-live-emerald">{right}</span>
    </div>
  );
}

function BooleanMark({ value }: { value: boolean | null }) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-dark-outline">
        <Minus size={12} strokeWidth={2} />
        unknown
      </span>
    );
  }
  return value ? (
    <span className="inline-flex items-center gap-1.5 text-live-emerald">
      <Check size={12} strokeWidth={2.5} />
      true
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-danger-rose">
      <X size={12} strokeWidth={2.5} />
      false
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[154px_minmax(0,1fr)] gap-3 border-b border-dark-outline-variant/60 py-1.5 last:border-0">
      <span className="font-body text-body-md leading-5 text-dark-on-surface-variant">{label}</span>
      <div className="min-w-0 font-mono text-mono-md leading-5">{children}</div>
    </div>
  );
}

function StatusPill({ label }: { label: string }) {
  return (
    <span className="shrink-0 rounded-sm border border-live-emerald bg-dark-surface-container-lowest px-2.5 py-1 font-mono text-mono-sm text-live-emerald">
      {label}
    </span>
  );
}

function PrimaryPanel() {
  const agent = ccdProvenance.primaryAgent;
  const binding = agent.binding;

  return (
    <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
      <article className="flex min-w-0 flex-col justify-between gap-4 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-6">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-dark-outline-variant pb-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-mono text-mono-sm text-dark-on-surface-variant">PRIMARY AGENT</span>
            <h3 className="font-headline text-title-lg tabular-nums text-dark-on-surface">
              #{agent.tokenId} · {agent.tokenAddress}
            </h3>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Prov kind="RECORDED" meta={ccdProvenance.sources.evidence} />
            <StatusPill label={agent.status} />
          </div>
        </header>

        <div>
          <Row label="Verified by Concordium">
            <span className="inline-flex items-center gap-1.5 text-live-emerald">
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
            <span className="text-dark-on-surface">{agent.badge.issues.length} issues</span>
          </Row>
          <Row label="Concordium owner">
            <span className="flex items-center gap-1.5">
              <span className="break-all" title={agent.ownerAccount}>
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
              className="inline-flex max-w-full items-center gap-1 text-dark-primary hover:underline"
            >
              <span className="break-all">v2.json</span>
              <ExternalLink size={10} strokeWidth={1.5} />
            </a>
          </Row>
          <Row label="Card SHA-256">
            <span className="flex items-center gap-1.5">
              <span className="break-all" title={agent.card.sha256}>
                {shortHash(agent.card.sha256)}
              </span>
              <span className="text-live-emerald">match</span>
              <CopyButton value={agent.card.sha256} />
            </span>
          </Row>
          <Row label="Card bytes / CAIP">
            <span className="text-dark-on-surface">
              {agent.card.bytes} bytes · {agent.card.caipCheck}
            </span>
          </Row>
        </div>
      </article>

      <article className="flex min-w-0 flex-col justify-between gap-4 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-6">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-dark-outline-variant pb-4">
          <div className="flex items-center gap-2">
            <KeyRound size={15} strokeWidth={1.5} className="text-dark-on-surface-variant" />
            <div className="flex flex-col gap-1">
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">CIS-8 BINDING</span>
              <h3 className="font-headline text-title-lg text-dark-on-surface">
                {binding.namespace} · secp256k1
              </h3>
            </div>
          </div>
          <StatusPill label={binding.status} />
        </header>

        <div>
          <Row label="EVM signer (AGENT_A)">
            <span className="flex items-center gap-1.5">
              <span className="break-all" title={binding.signingEvmAddress}>
                {shortAddress(binding.signingEvmAddress)}
              </span>
              <CopyButton value={binding.signingEvmAddress} />
            </span>
          </Row>
          <Row label="CIS-8 owner">
            <span className="flex items-center gap-1.5">
              <span className="break-all" title={binding.ownerAccount}>
                {shortAddress(binding.ownerAccount)}
              </span>
              <CopyButton value={binding.ownerAccount} />
            </span>
          </Row>
          <Row label="External reference">
            <span className="text-dark-on-surface">token #{binding.externalReferenceTokenId}</span>
          </Row>
          <Row label="Public key">
            <span className="flex items-center gap-1.5">
              <span className="break-all" title={binding.publicKeyHex}>
                {binding.publicKeyHex.slice(0, 18)}…{binding.publicKeyHex.slice(-10)}
              </span>
              <CopyButton value={binding.publicKeyHex} />
            </span>
          </Row>
          <Row label="Canonical SHA-256">
            <span className="flex items-center gap-1.5">
              <span className="break-all" title={binding.canonicalSha256}>
                {shortHash(binding.canonicalSha256)}
              </span>
              <CopyButton value={binding.canonicalSha256} />
            </span>
          </Row>
          <Row label="Contracts">
            <span>
              CIS-8004 {ccdProvenance.network.cis8004Label} · CIS-8{" "}
              {ccdProvenance.network.cis8Label}
            </span>
          </Row>
        </div>

        <div className="flex items-start gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4">
          <Fingerprint size={13} strokeWidth={1.5} className="mt-[3px] shrink-0 text-dark-outline" />
          <p className="min-w-0 font-body text-body-md leading-relaxed text-dark-on-surface-variant">
            The EVM key is proven by the CIS-8 external-key binding.{" "}
            <span className="font-mono text-mono-md text-dark-primary">setAgentWallet</span> is
            skipped because it requires a Base58 Concordium account and an ed25519 proof.
          </p>
        </div>
      </article>
    </div>
  );
}

function ScenarioPipeline({ scenario }: { scenario: Scenario }) {
  const checks = scenario.checks;
  const firstFailure = STEPS.findIndex((step) => !checks[step.key]);
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
      {STEPS.map((step, index) => {
        const passed = checks[step.key];
        const skipped = firstFailure >= 0 && index > firstFailure;
        const status = passed ? "PASS" : skipped ? "SKIPPED" : "FAIL";
        const tone = passed
          ? "text-live-emerald"
          : skipped
            ? "text-dark-outline"
            : "text-danger-rose";
        return (
          <div
            key={step.key}
            className="flex min-w-0 items-center justify-between rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-2.5"
          >
            <span className="font-label text-label-lg text-dark-on-surface">{step.label}</span>
            <span className={`font-mono text-mono-sm ${tone}`}>{status}</span>
          </div>
        );
      })}
    </div>
  );
}

function ScenarioPanel({ scenario }: { scenario: Scenario }) {
  const revokeTx = "revokeTx" in scenario ? scenario.revokeTx : undefined;
  const tone = scenario.allowed ? "text-live-emerald" : "text-danger-rose";
  return (
    <div className="min-w-0 overflow-hidden rounded-md border border-dark-outline-variant bg-dark-surface-container-low">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dark-outline-variant bg-dark-surface-container px-6 py-3">
        <div className="min-w-0">
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">{scenario.agentLabel}</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`font-mono text-title-lg ${tone}`}>{scenario.code}</span>
            <span className="font-mono text-mono-sm text-dark-on-surface-variant">
              agent #{scenario.tokenId}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-sm border border-dark-outline-variant bg-dark-surface-container-lowest px-2 py-1 font-mono text-mono-sm text-dark-on-surface-variant">
            Signing calls: <span className="text-dark-on-surface">{scenario.signingCalls}</span>
          </span>
          <Prov kind="RECORDED" meta={ccdProvenance.sources.evidence} />
        </div>
      </div>

      <div className="space-y-5 p-6">
        <ScenarioPipeline scenario={scenario} />

        <div className="grid gap-6 border-t border-dark-outline-variant/60 pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">REASON</p>
            {scenario.reasons.length === 0 ? (
              <p className="mt-1.5 text-body-md text-live-emerald">
                All four checks passed. Proceeding to the calldata verifier.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1.5">
                {scenario.reasons.map((reason) => (
                  <li
                    key={reason}
                    className="flex gap-2 font-mono text-mono-md leading-relaxed text-danger-rose"
                  >
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-danger-rose" />
                    <span className="break-words">{reason}</span>
                  </li>
                ))}
              </ul>
            )}
            {scenario.allowed ? (
              <p className="mt-2 font-body text-body-md leading-relaxed text-dark-on-surface-variant">
                The authorization decision is recorded in the Article 12 journal below.
              </p>
            ) : (
              <p className="mt-2 font-body text-body-md leading-relaxed text-dark-on-surface-variant">
                The gate stops before swap verification, so the signing callback is never called.
              </p>
            )}
          </div>

          <div className="min-w-0 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4">
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">SNAPSHOT</p>
            <div className="mt-2 space-y-1 font-mono text-mono-md">
              <SnapshotRow label="Status" value={scenario.snapshot.status} />
              <SnapshotRow
                label="EVM key"
                value={shortAddress(scenario.signingEvmAddress)}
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
                className="mt-3 inline-flex items-center gap-1 break-all border-t border-dark-outline-variant/60 pt-2.5 font-mono text-mono-sm text-danger-rose hover:underline"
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

function SnapshotRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-dark-outline-variant/60 py-1 last:border-0">
      <span className="shrink-0 text-dark-on-surface-variant">{label}</span>
      <span className="min-w-0 truncate text-dark-on-surface" title={value}>
        {value}
      </span>
    </div>
  );
}

export function IdentityGate() {
  const [selected, setSelected] = useState(ccdProvenance.scenarios[0]?.id ?? "authorized");
  const scenario =
    ccdProvenance.scenarios.find((item) => item.id === selected) ?? ccdProvenance.scenarios[0];

  if (scenario === undefined) return null;

  return (
    <div className="space-y-8">
      <SectionHead
        title="Identity Gate"
        aside="Concordium accountability plane · mandatory before signing"
        right={`CIS-8004 ${ccdProvenance.network.cis8004Label} · CIS-8 ${ccdProvenance.network.cis8Label}`}
      />

      <PrimaryPanel />

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-headline text-title-md text-dark-on-surface">Scenario switcher</h3>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">
            Three live-backed decisions from the recorded gate run
          </p>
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
                className={`flex min-h-[64px] flex-col items-start justify-center gap-1 rounded border px-4 py-2.5 text-left transition-colors duration-state-change ${
                  active
                    ? item.allowed
                      ? "border-accent bg-dark-surface-container-high"
                      : "border-danger-rose bg-dark-surface-container-high"
                    : "border-dark-outline-variant bg-dark-surface-container-lowest hover:border-dark-outline"
                }`}
              >
                <span className="font-label text-label-lg text-dark-on-surface">{item.title}</span>
                <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                  {item.agentLabel}
                </span>
                <span
                  className={`font-mono text-mono-sm ${
                    item.allowed ? "text-live-emerald" : "text-danger-rose"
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
