import { createContext, useContext, useState, type ReactNode } from "react";
import type { HighlightTarget } from "../lib/highlight";

const HighlightContext = createContext<{
  target: HighlightTarget;
  setTarget: (target: HighlightTarget) => void;
}>({ target: null, setTarget: () => undefined });

export function HighlightProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HighlightTarget>(null);
  return (
    <HighlightContext.Provider value={{ target, setTarget }}>
      {children}
    </HighlightContext.Provider>
  );
}

export function useHighlight() {
  return useContext(HighlightContext);
}
