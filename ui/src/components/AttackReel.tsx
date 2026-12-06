import { useEffect, useState } from "react";
import { Check, Minus, Pause, Play, X } from "lucide-react";
import { captured } from "../lib/captured";

const NODES = [
  { id: "mandate", label: "Mandate" },
  { id: "policy", label: "Policy" },
  { id: "quote", label: "Quote" },
  { id: "envelope", label: "Envelope" },
  { id: "decode", label: "Decode" },
  { id: "commands", label: "Commands" },
  { id: "calldata", label: "Calldata" },
  { id: "slippage", label: "Floors" },
] as const;

type NodeState = "idle" | "active" | "passed" | "blocked" | "skipped";

function useReducedMotion() {
  const [reduce, setReduce] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduce(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduce;
}

const NODE_TONE: Record<NodeState, string> = {
  idle: "border-line bg-surface-2 text-muted",
  active: "border-accent bg-accent/15 text-accent",
  passed: "border-passed/50 bg-passed/10 text-passed",
  blocked: "border-blocked bg-blocked/15 text-blocked",
  skipped: "border-line bg-surface-2 text-muted",
};

/**
 * Autoplaying replay of the nine recorded attacks. The token walks the eight
 * verifier steps, the failing step turns red with its reason code, then the
 * reel advances. Hover, focus or a click pauses it; reduced motion never
 * autoplays.
 */
export function AttackReel() {
  const reduce = useReducedMotion();
  const attacks = captured.attacks;
  const [index, setIndex] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(!reduce);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (reduce) setPlaying(false);
  }, [reduce]);

  const attack = attacks[index] ?? attacks[0];
  const trace = attack?.verdict.trace ?? [];
  const firstStop = trace.findIndex((event) => event.verdict !== "pass");
  const stopIndex = firstStop === -1 ? NODES.length - 1 : Math.min(firstStop, NODES.length - 1);
  const code = trace[stopIndex]?.code ?? attack?.verdict.code ?? "BLOCKED";
  const paused = !playing || hovered || focused;
  const blockedNow = cursor >= stopIndex;

  useEffect(() => {
    if (paused) return;
    if (cursor < stopIndex) {
      const timer = window.setTimeout(() => {
        setCursor((value) => Math.min(value + 1, stopIndex));
      }, 500);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      setIndex((value) => (value + 1) % attacks.length);
      setCursor(0);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [paused, cursor, stopIndex, index, attacks.length]);

  if (attack === undefined) return null;

  const stateOf = (step: number): NodeState => {
    const verdict = trace[step]?.verdict;
    if (step < cursor) return verdict === "pass" ? "passed" : "skipped";
    if (step > cursor) {
      if (cursor === stopIndex) return verdict === "pass" ? "passed" : "skipped";
      return "idle";
    }
    if (verdict === "fail") return "blocked";
    if (verdict === "skip") return "skipped";
    return cursor === stopIndex ? "passed" : "active";
  };

  return (
    <div
      tabIndex={0}
      className="relative select-none overflow-hidden rounded-panel border border-line bg-surface p-5"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={(event) => {
        if (event.target === event.currentTarget) setFocused(true);
      }}
      onBlur={(event) => {
        if (event.target === event.currentTarget) setFocused(false);
      }}
      onClick={() => setPlaying((value) => !value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setPlaying((value) => !value);
        }
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] text-secondary">Attack replay · {index + 1} of {attacks.length}</p>
          <p className="mt-1 truncate text-[18px] font-medium tracking-[-0.01em] text-primary">
            {attack.label}
          </p>
        </div>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setPlaying((value) => !value);
          }}
          aria-label={playing ? "Pause attack replay" : "Play attack replay"}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-control px-2 py-1 text-[12px] text-secondary transition-colors hover:bg-surface-2 hover:text-primary"
        >
          {playing ? <Pause size={12} strokeWidth={1.75} /> : <Play size={12} strokeWidth={1.75} />}
          {playing ? "Pause" : "Play"}
        </button>
      </div>

      <div className="relative mt-7">
        <div className="pointer-events-none absolute inset-x-0 top-[18px] hidden sm:block" aria-hidden>
          <div
            className="w-[12.5%]"
            style={{
              transform: `translateX(${cursor * 100}%)`,
              transition: "transform 500ms ease-in-out",
            }}
          >
            <span className="mx-auto block h-2 w-2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_0_4px_rgba(45,212,191,0.12)]" />
          </div>
        </div>

        <div className="relative grid grid-cols-8 gap-y-4">
          {NODES.map((node, step) => {
            const state = stateOf(step);
            return (
              <div key={node.id} className="relative flex min-w-0 flex-col items-center gap-1.5">
                {step < NODES.length - 1 ? (
                  <span
                    aria-hidden
                    className="absolute left-1/2 top-[15px] hidden h-px w-full bg-line sm:block"
                  >
                    <span
                      className={`absolute inset-y-0 left-0 w-full origin-left bg-accent transition-transform duration-500 ease-in-out ${
                        state === "passed" ? "scale-x-100" : "scale-x-0"
                      }`}
                    />
                  </span>
                ) : null}
                <div
                  className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border text-[11px] transition-colors duration-200 sm:h-9 sm:w-9 sm:text-[12px] ${NODE_TONE[state]}`}
                >
                  {state === "passed" ? (
                    <Check size={13} strokeWidth={2} />
                  ) : state === "blocked" ? (
                    <X size={13} strokeWidth={2} />
                  ) : state === "skipped" ? (
                    <Minus size={13} strokeWidth={2} />
                  ) : (
                    <span>{step + 1}</span>
                  )}
                </div>
                <span
                  className={`max-w-full truncate text-[9.5px] leading-none sm:text-[10.5px] ${
                    state === "blocked" ? "text-blocked" : state === "active" ? "text-accent" : "text-muted"
                  }`}
                >
                  {node.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-3">
        <p className="min-w-0 truncate text-[12px] text-secondary">
          {paused ? "Paused" : blockedNow ? "Blocked" : "Running"} · {NODES[cursor]?.label ?? "Mandate"} check
        </p>
        <p
          className={`min-w-0 break-all font-mono text-[11px] ${blockedNow ? "text-blocked" : "text-muted"}`}
          title={blockedNow ? code : undefined}
        >
          {blockedNow ? code : "…"}
        </p>
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        Nine recorded attacks, each blocked at its first failing check. Hover or click to pause.
      </p>
    </div>
  );
}
