import { ExternalLink, Github, ShieldCheck } from "lucide-react";
import { ccdProvenance } from "../data/ccd-provenance";

export type BlockState = { number: bigint | null; stale: boolean };

const SECTIONS = [
  { id: "identity-gate", label: "Identity Gate" },
  { id: "audit", label: "Audit (Art. 12)" },
  { id: "guardrail", label: "Calldata Guardrail" },
  { id: "evidence", label: "Evidence" },
];

export function Header({ block }: { block: BlockState }) {
  const live = block.number !== null && !block.stale;
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg">
      <div className="mx-auto flex min-h-14 max-w-[1240px] flex-wrap items-center gap-x-6 gap-y-1 px-5 sm:px-8">
        <a href="#top" className="flex shrink-0 items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-control border border-line bg-surface-2 text-primary">
            <ShieldCheck size={15} strokeWidth={1.5} />
          </span>
          <span className="text-[14px] font-semibold tracking-tight text-primary">VeriGate</span>
        </a>

        <nav className="order-3 -mb-px flex w-full gap-5 sm:order-none sm:w-auto" aria-label="Sections">
          {SECTIONS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="border-b-2 border-transparent px-0.5 pb-2 pt-2 text-[13px] text-secondary transition-colors hover:border-line hover:text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-4">
          <span
            className="inline-flex items-center gap-1.5 text-[12px] text-secondary"
            title="Concordium TestNet is the identity plane"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Concordium {ccdProvenance.network.nameLabel.replace("Concordium ", "")}
          </span>
          <span
            className="hidden items-center gap-1.5 text-[12px] text-secondary sm:inline-flex"
            title="Sepolia block height, read from the public RPC pool every 12 seconds"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-passed" : "bg-muted"}`} />
            Sepolia 11155111
          </span>
          <span className="hidden items-center gap-1.5 text-[12px] text-secondary md:inline-flex">
            <span className="text-muted">block</span>
            <span className="font-mono text-[11.5px] text-primary">
              {block.number === null ? "—" : Number(block.number).toLocaleString("en-US")}
            </span>
            {block.stale ? <span className="text-muted">stale</span> : null}
          </span>
          <a
            href={ccdProvenance.links.github}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 text-[12px] text-secondary transition-colors hover:text-primary sm:inline-flex"
          >
            <Github size={13} strokeWidth={1.5} />
            Source
            <ExternalLink size={10} strokeWidth={1.5} />
          </a>
        </div>
      </div>
    </header>
  );
}
