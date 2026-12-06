import { captured } from "../lib/captured";

const ARCHITECTURE = [
  {
    tag: "01",
    title: "Intent",
    body: "The agent proposes token, amount, recipient, and deadline.",
  },
  {
    tag: "02",
    title: "Mandate",
    body: "An owner-signed policy bounds the intent; the EIP-712 signature is checked.",
  },
  {
    tag: "03",
    title: "Hardening",
    body: "Missing minHopPriceX36 floors are derived and injected — one field, nothing else.",
  },
  {
    tag: "04",
    title: "Verify ×8",
    body: "The same verifier module runs in the browser, CI, and the backend with a fail-closed trace; CI also runs 264 differential comparisons vs the official SDK with 0 mismatches.",
  },
  {
    tag: "05",
    title: "Broadcast",
    body: "Only an allowed verdict can leave the system; the console itself never sends.",
  },
];

const ROADMAP = [
  {
    state: "shipped",
    title: "Calldata hardening",
    body: "Raw payload blocked, hardened payload executed, nine attacks recorded with expected codes.",
  },
  {
    state: "shipped",
    title: "ENS identity",
    body: "ENSIP-25 / 26 / 28 / 31 records live on Sepolia; AgentRegistry ownerOf read back.",
  },
  {
    state: "shipped",
    title: "Browser parity",
    body: "The UI imports src/browser.ts; 264 differential comparisons vs the official SDK (V2_1_2) pass with 0 mismatches.",
  },
  {
    state: "next",
    title: "More venues",
    body: "SwapRouter02 fallback is verified; next is a second router family and Permit2 batch flows.",
  },
  {
    state: "next",
    title: "Policy registry",
    body: "Per-agent mandates stored as ENS records with revocation and rotation.",
  },
];

const WORKSTREAMS = [
  {
    role: "Agentic execution",
    body: "Universal Router calldata, Permit2 approvals, Sepolia evidence.",
  },
  {
    role: "Verification and policy",
    body: "Eight-step trace, fail-closed reason codes, parity and provenance tests.",
  },
  {
    role: "Interface and evidence",
    body: "Read-only console, live ENS reads, public deployment and build scan.",
  },
];

const LIMITATIONS = [
  {
    title: "Testnet only",
    body: "Sepolia (11155111); no mainnet funds.",
  },
  {
    title: "Single-hop redundancy",
    body: "minHopPriceX36 is redundant with amountOutMin on a 1-hop route; load-bearing on multi-hop.",
  },
  {
    title: "Runtime decoder",
    body: "Pure-viem. Official @uniswap/universal-router-sdk V2_1_2 is the CI differential parity reference (264 checks, 0 mismatches).",
  },
  {
    title: "Draft ENSIPs",
    body: "ENSIP-25/26/28/31 are draft standards; pinned specs with retrieval dates are in specs/DECISIONS.md.",
  },
  {
    title: "Public RPC reads",
    body: "Browser reads depend on public Sepolia RPCs (multi-provider fallback + explicit RECORDED — live RPC unavailable fallback badge).",
  },
];

const LINKS = [
  {
    label: "Source",
    value: "github.com/vektorG/mandate-fleet",
    href: captured.links.github,
  },
  {
    label: "ENS app",
    value: captured.ens.names[0]?.name ?? "mfleet-alpha.eth",
    href: `https://sepolia.app.ens.domains/${captured.ens.names[0]?.name ?? ""}`,
  },
  {
    label: "AgentRegistry",
    value: captured.ens.agentRegistry.address,
    href: `https://sepolia.etherscan.io/address/${captured.ens.agentRegistry.address}`,
  },
  {
    label: "Hardened swap",
    value: captured.hardened.txHash ?? "",
    href: captured.hardened.explorer ?? "#",
  },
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

export function BelowFold() {
  return (
    <div className="mt-24 space-y-24 border-t border-line pt-12">
      <section>
        <SectionHead title="Architecture" aside="One verifier, two runtimes" />
        <div className="grid md:grid-cols-5 md:divide-x md:divide-line">
          {ARCHITECTURE.map((item, index) => (
            <div
              key={item.title}
              className={`min-w-0 py-5 md:px-4 ${
                index === 0 ? "md:pl-0" : ""
              } border-b border-line last:border-b-0 md:border-b-0 ${
                index === ARCHITECTURE.length - 1 ? "md:pr-0" : ""
              }`}
            >
              <p className="text-[11px] text-muted">{item.tag}</p>
              <h3 className="mt-1.5 text-[13px] font-medium text-primary">{item.title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-secondary">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:gap-12">
        <div>
          <SectionHead title="Roadmap" aside="Shipped and next" />
          <div>
            {ROADMAP.map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-4 border-b border-line py-3 last:border-b-0"
              >
                <span
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    item.state === "shipped" ? "bg-accent" : "bg-muted"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h3 className="text-[13px] font-medium text-primary">{item.title}</h3>
                    <span
                      className={`text-[12px] ${
                        item.state === "shipped" ? "text-accent" : "text-secondary"
                      }`}
                    >
                      {item.state === "shipped" ? "Shipped" : "Next"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-secondary">{item.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <SectionHead title="Solo builder" aside="One maintainer, three workstreams" />
          <div className="border-b border-line py-3">
            <p className="text-[13px] font-medium text-primary">kolit_vlom · GitHub vektorG</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-secondary">
              Independent build covering execution, verification, and the read-only console.
            </p>
          </div>
          <p className="mt-3 text-[12px] text-muted">Workstreams</p>
          <div>
            {WORKSTREAMS.map((item) => (
              <div key={item.role} className="border-b border-line py-3 last:border-b-0">
                <h3 className="text-[13px] font-medium text-primary">{item.role}</h3>
                <p className="mt-0.5 text-[12px] leading-relaxed text-secondary">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section>
        <SectionHead title="Limitations" aside="Known scope and constraints" />
        <div className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {LIMITATIONS.map((item, index) => (
            <div
              key={item.title}
              className={`min-w-0 border-t border-line py-5 pr-2 ${
                index === LIMITATIONS.length - 1 ? "sm:col-span-2" : ""
              }`}
            >
              <h3 className="text-[13px] font-medium text-primary">{item.title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-secondary">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionHead title="Links" aside="Public records" />
        <div className="grid gap-x-6 gap-y-0 sm:grid-cols-2 lg:grid-cols-4">
          {LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="group min-w-0 border-b border-line py-3 transition-colors hover:border-accent/40"
            >
              <p className="text-[12px] text-secondary transition-colors group-hover:text-primary">
                {link.label}
              </p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-primary group-hover:text-accent">
                {link.value}
              </p>
            </a>
          ))}
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <p className="text-[12px] text-muted">MandateFleet · pre-sign guardrails · Sepolia 11155111</p>
        <p className="text-[12px] text-muted">Read-only console · no keys · no signing · no broadcast</p>
      </footer>
    </div>
  );
}
