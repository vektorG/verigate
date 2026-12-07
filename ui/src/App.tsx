import { useEffect, useState } from "react";
import { Header, type BlockState } from "./components/Header";
import { Hero } from "./components/Hero";
import { IdentityGate } from "./components/IdentityGate";
import { Audit } from "./components/Audit";
import { Guardrail } from "./components/Guardrail";
import { Evidence } from "./components/Evidence";
import { BelowFold } from "./components/BelowFold";
import { publicClient } from "./lib/ens";

const BLOCK_INTERVAL_MS = 12_000;

export function App() {
  const [block, setBlock] = useState<BlockState>({ number: null, stale: false });

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const poll = () => {
      publicClient
        .getBlockNumber()
        .then((number) => {
          if (!cancelled) setBlock({ number, stale: false });
        })
        .catch(() => {
          if (!cancelled) setBlock((previous) => ({ ...previous, stale: true }));
        })
        .finally(() => {
          if (!cancelled) timer = window.setTimeout(poll, BLOCK_INTERVAL_MS);
        });
    };

    poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  return (
    <div className="relative flex min-h-screen flex-col">
      <div className="arch-grid-bg pointer-events-none fixed inset-0 z-0" aria-hidden="true" />
      <Header block={block} />
      <main className="relative z-10 flex-1">
        <div className="mx-auto w-full max-w-page px-6 lg:px-8">
          <div className="animate-fade-up pb-16 pt-10 lg:pb-section lg:pt-14">
            <Hero />
          </div>
          <section
            id="identity-gate"
            className="scroll-mt-24 border-t border-dark-outline-variant py-16"
          >
            <IdentityGate />
          </section>
          <section id="audit" className="scroll-mt-24 border-t border-dark-outline-variant py-16">
            <Audit />
          </section>
          <section
            id="calldata-guardrail"
            className="scroll-mt-24 border-t border-dark-outline-variant py-16"
          >
            <Guardrail />
          </section>
          <section id="evidence" className="scroll-mt-24 border-t border-dark-outline-variant py-16">
            <Evidence />
          </section>
          <BelowFold />
        </div>
      </main>
    </div>
  );
}
