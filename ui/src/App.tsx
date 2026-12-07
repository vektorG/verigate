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
    <div className="min-h-screen">
      <Header block={block} />
      <main className="mx-auto w-full max-w-[1240px] px-5 pb-16 pt-10 sm:px-8">
        <div className="animate-fade-up">
          <Hero />
        </div>
        <div className="mt-24 space-y-28">
          <section id="identity-gate" className="scroll-mt-24">
            <IdentityGate />
          </section>
          <section id="audit" className="scroll-mt-24">
            <Audit />
          </section>
          <section id="guardrail" className="scroll-mt-24">
            <Guardrail />
          </section>
          <section id="evidence" className="scroll-mt-24">
            <Evidence />
          </section>
        </div>
        <BelowFold />
      </main>
    </div>
  );
}
