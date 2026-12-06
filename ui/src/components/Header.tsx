import { ExternalLink, Github, ShieldCheck } from "lucide-react";
import { GITHUB_URL } from "../lib/captured";

export type TabId = "guardrail" | "fleet" | "evidence";

export type BlockState = { number: bigint | null; stale: boolean };

const TABS: { id: TabId; label: string }[] = [
  { id: "guardrail", label: "Guardrail" },
  { id: "fleet", label: "Fleet" },
  { id: "evidence", label: "Evidence" },
];

export function Header({
  tab,
  onTab,
  block,
}: {
  tab: TabId;
  onTab: (tab: TabId) => void;
  block: BlockState;
}) {
  const live = block.number !== null && !block.stale;
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg">
      <div className="mx-auto flex min-h-14 max-w-[1240px] flex-wrap items-center gap-x-6 gap-y-1 px-5 sm:px-8">
        <a href="#guardrail" className="flex shrink-0 items-center gap-2.5" onClick={(event) => {
          event.preventDefault();
          onTab("guardrail");
        }}>
          <span className="flex h-7 w-7 items-center justify-center rounded-control border border-line bg-surface-2 text-primary">
            <ShieldCheck size={15} strokeWidth={1.5} />
          </span>
          <span className="text-[14px] font-semibold tracking-tight text-primary">MandateFleet</span>
        </a>

        <nav className="order-3 -mb-px flex w-full gap-5 sm:order-none sm:w-auto" aria-label="Sections">
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTab(item.id)}
                aria-current={active ? "page" : undefined}
                className={`border-b-2 px-0.5 pb-2 pt-2 text-[13px] transition-colors ${
                  active
                    ? "border-accent text-primary"
                    : "border-transparent text-secondary hover:text-primary"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-4">
          <span
            className="inline-flex items-center gap-1.5 text-[12px] text-secondary"
            title="Sepolia block height, read from the public RPC pool every 12 seconds"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-passed" : "bg-muted"}`} />
            Sepolia 11155111
          </span>
          <span className="inline-flex items-center gap-1.5 text-[12px] text-secondary">
            <span className="text-muted">block</span>
            <span className="font-mono text-[11.5px] text-primary">
              {block.number === null ? "—" : Number(block.number).toLocaleString("en-US")}
            </span>
            {block.stale ? <span className="text-muted">stale</span> : null}
          </span>
          <a
            href={GITHUB_URL}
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
