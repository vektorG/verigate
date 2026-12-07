import { captured } from "../lib/captured";
import { ccdProvenance } from "../data/ccd-provenance";

const ARCHITECTURE = [
  {
    tag: "01",
    title: "Identity",
    body: "Concordium CIS-8004 is_active, the served card hash, and the Concordium badge are read in order.",
  },
  {
    tag: "02",
    title: "Binding",
    body: "CIS-8 binds the EVM signing key to the agent owner on eip155:11155111.",
  },
  {
    tag: "03",
    title: "Mandate",
    body: "The inherited EIP-712 mandate bounds token, amount, recipient, router, and deadline.",
  },
  {
    tag: "04",
    title: "Hardening",
    body: "Missing minHopPriceX36 floors are derived and injected — one field, nothing else.",
  },
  {
    tag: "05",
    title: "Verify ×8",
    body: "The same calldata verifier runs in the browser and CI with a fail-closed trace and 264 parity checks.",
  },
  {
    tag: "06",
    title: "Broadcast",
    body: "Only an allowed verdict can reach a signer; the console itself never sends.",
  },
];

const ROADMAP = [
  {
    state: "shipped",
    title: "Concordium identity gate",
    body: "Agent #1834 is Active with a matching card, a valid badge, and a CIS-8 key binding.",
  },
  {
    state: "shipped",
    title: "Live revoke proof",
    body: "Canary #1979 was revoked on testnet; the gate returns IDENTITY_REVOKED with 0 signing calls.",
  },
  {
    state: "shipped",
    title: "Article 12 anchor",
    body: "A three-entry SHA-256 journal is anchored with CIS-8004.setMetadata; readback matches.",
  },
  {
    state: "shipped",
    title: "Inherited guardrail",
    body: "Raw payload blocked, hardened payload executed, nine attacks recorded, ENSv2 records live.",
  },
  {
    state: "next",
    title: "Mainnet config",
    body: "Swap the testnet contracts, genesis, and gRPC endpoint; no Rust contract changes are required.",
  },
  {
    state: "next",
    title: "More venues",
    body: "SwapRouter02 is verified; next is a second router family and Permit2 batch flows.",
  },
];

const WORKSTREAMS = [
  {
    role: "Concordium accountability",
    body: "CIS-8004 registration, card hashing, badge checks, CIS-8 binding, revoke proof, Merkle anchor.",
  },
  {
    role: "Verification and policy",
    body: "Identity gate first, then the inherited eight-step calldata trace, fail-closed.",
  },
  {
    role: "Interface and evidence",
    body: "Read-only console, downloadable Article 12 exports, live CCDScan and Etherscan records.",
  },
];

const LIMITATIONS = [
  {
    title: "Testnet only",
    body: "Concordium TestNet plus Sepolia (11155111); no mainnet funds.",
  },
  {
    title: "x402Support: false",
    body: "The hosted agent card explicitly disables x402 support; no payment claim is made.",
  },
  {
    title: "setAgentWallet skipped",
    body: "CIS-8004 setAgentWallet requires a Base58 Concordium account and an ed25519 proof; AGENT_A is an EVM key. The EVM binding is proven through CIS-8 instead.",
  },
  {
    title: "InvalidMetadata -7208",
    body: "Storing the 32 raw Merkle-root bytes was rejected. The root is stored as UTF-8 ASCII hex and read back as the same 64-character string.",
  },
  {
    title: "Single-hop redundancy",
    body: "minHopPriceX36 is redundant with amountOutMin on a 1-hop route; load-bearing on multi-hop.",
  },
  {
    title: "Draft ENSIPs",
    body: "ENSIP-25/26/28/31 are draft standards; pinned specs with retrieval dates are in specs/DECISIONS.md.",
  },
  {
    title: "Public RPC reads",
    body: "Sepolia reads depend on public RPCs (multi-provider fallback plus an explicit recorded fallback badge). Concordium values are recorded from the live evidence files.",
  },
];

const LINKS = [
  {
    label: "Live console",
    value: "vektorg.github.io/verigate",
    href: ccdProvenance.links.demo,
  },
  {
    label: "Agent card v2",
    value: "cards/v2.json",
    href: ccdProvenance.links.agentCard,
  },
  {
    label: "Article 12 anchor",
    value: ccdProvenance.audit.anchor.txHash,
    href: ccdProvenance.audit.anchor.ccdscanUrl,
  },
  {
    label: "Hardened swap",
    value: captured.hardened.txHash ?? "",
    href: captured.hardened.explorer ?? "#",
  },
  {
    label: "Source",
    value: "github.com/vektorG/verigate",
    href: ccdProvenance.links.github,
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
        <SectionHead title="Architecture" aside="Two planes, one gate" />
        <div className="grid md:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-line">
          {ARCHITECTURE.map((item, index) => (
            <div
              key={item.title}
              className={`min-w-0 border-b border-line py-5 lg:border-b-0 lg:px-4 ${
                index === 0 ? "lg:pl-0" : ""
              } ${index === ARCHITECTURE.length - 1 ? "lg:pr-0" : ""}`}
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
              Independent build covering the Concordium identity plane, the inherited execution
              guardrail, and the read-only console.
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
        <SectionHead title="Honest limitations" aside="Known scope and constraints" />
        <div className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {LIMITATIONS.map((item) => (
            <div key={item.title} className="min-w-0 border-t border-line py-5 pr-2">
              <h3 className="text-[13px] font-medium text-primary">{item.title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-secondary">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionHead title="Links" aside="Public records" />
        <div className="grid gap-x-6 gap-y-0 sm:grid-cols-2 lg:grid-cols-5">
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
        <p className="text-[12px] text-muted">
          VeriGate · Concordium identity + Sepolia execution · inherited MandateFleet guardrails
        </p>
        <p className="text-[12px] text-muted">Read-only console · no keys · no signing · no broadcast</p>
      </footer>
    </div>
  );
}
