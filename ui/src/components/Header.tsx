import { ExternalLink } from "lucide-react";
import { ccdProvenance } from "../data/ccd-provenance";

export type BlockState = { number: bigint | null; stale: boolean };

const SECTIONS = [
  { id: "identity-gate", label: "Identity Gate" },
  { id: "audit", label: "Audit (Art. 12)" },
  { id: "calldata-guardrail", label: "Calldata Guardrail" },
  { id: "evidence", label: "Evidence" },
];

function ShieldMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path
        d="M14 2L25 7.5V15.5C25 21.2 20.3 25.4 14 27C7.7 25.4 3 21.2 3 15.5V7.5L14 2Z"
        className="fill-dark-surface-container stroke-dark-primary"
        strokeWidth="2"
      />
      <path
        d="M10.5 14.2L13 16.7L18 11.5"
        className="stroke-live-emerald"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Header({ block }: { block: BlockState }) {
  const live = block.number !== null && !block.stale;
  const blockLabel =
    block.number === null ? "—" : Number(block.number).toLocaleString("en-US");

  return (
    <>
      <div className="relative z-40 border-b border-dark-outline-variant bg-dark-surface-container-low px-6 py-2 lg:px-8">
        <div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="whitespace-nowrap rounded-sm bg-dark-primary-container px-2 py-0.5 font-mono text-mono-sm text-dark-on-primary-container">
              READ-ONLY
            </span>
            <span className="hidden truncate font-label text-label-sm text-dark-on-surface-variant sm:inline">
              No keys in browser · {ccdProvenance.network.nameLabel} + Sepolia 11155111
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-live-emerald" aria-hidden="true" />
              {ccdProvenance.network.nameLabel}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  live ? "bg-live-emerald" : "bg-dark-outline"
                }`}
                aria-hidden="true"
              />
              Sepolia block {blockLabel}
              {block.stale ? (
                <span className="text-dark-outline">stale</span>
              ) : null}
            </span>
          </div>
        </div>
      </div>

      <header className="sticky top-0 z-40 border-b border-dark-outline-variant bg-dark-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-6 px-6 lg:px-8">
          <a
            href="#top"
            className="flex shrink-0 items-center gap-2 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-dark-primary"
          >
            <ShieldMark />
            <span className="font-headline text-title-lg tracking-tight text-dark-on-surface">
              VeriGate
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
            {SECTIONS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="font-label text-label-lg text-dark-on-surface-variant transition-colors duration-state-change hover:text-dark-on-surface"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={ccdProvenance.links.github}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden items-center justify-center gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-low px-4 py-2 font-label text-label-lg text-dark-on-surface transition-colors duration-state-change ease-state-change hover:border-dark-outline hover:bg-dark-surface-container sm:inline-flex"
            >
              <span>Source</span>
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
            <a
              href="#calldata-guardrail"
              className="inline-flex items-center justify-center rounded bg-dark-primary-container px-4 py-2 font-label text-label-lg text-dark-on-primary-container transition-colors duration-state-change ease-state-change hover:bg-accent"
            >
              Attack Console
            </a>
          </div>
        </div>
      </header>
    </>
  );
}
