import { useEffect, useState } from "react";
import { Header, type BlockState, type TabId } from "./components/Header";
import { Guardrail } from "./components/Guardrail";
import { Fleet } from "./components/Fleet";
import { Evidence } from "./components/Evidence";
import { BelowFold } from "./components/BelowFold";
import { publicClient } from "./lib/ens";

const TABS: TabId[] = ["guardrail", "fleet", "evidence"];
const BLOCK_INTERVAL_MS = 12_000;

function initialTab(): TabId {
  const hash = window.location.hash.replace("#", "") as TabId;
  return TABS.includes(hash) ? hash : "guardrail";
}

export function App() {
  const [tab, setTab] = useState<TabId>(initialTab);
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

  const changeTab = (next: TabId) => {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="min-h-screen">
      <Header tab={tab} onTab={changeTab} block={block} />
      <main className="mx-auto w-full max-w-[1240px] px-5 pb-16 pt-10 sm:px-8">
        <div key={tab} className="animate-fade-up">
          {tab === "guardrail" ? <Guardrail /> : null}
          {tab === "fleet" ? <Fleet /> : null}
          {tab === "evidence" ? <Evidence /> : null}
        </div>
        <BelowFold />
      </main>
    </div>
  );
}
