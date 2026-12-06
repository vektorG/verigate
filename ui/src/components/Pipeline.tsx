import { useEffect, useRef, useState } from "react";
import { Check, X, Minus } from "lucide-react";
import { isStepHot } from "../lib/highlight";
import { useHighlight } from "./Highlight";

const STEPS = [
  { id: "mandate", label: "Mandate" },
  { id: "policy", label: "Policy" },
  { id: "quote", label: "Quote" },
  { id: "envelope", label: "Envelope" },
  { id: "decode", label: "Decode" },
  { id: "commands", label: "Commands" },
  { id: "calldata", label: "Calldata" },
  { id: "slippage", label: "Floors" },
];

type Trace = { step: string; verdict: string; code?: string };

type NodeState = "idle" | "active" | "passed" | "blocked" | "skipped";

function eventOf(step: string, trace?: Trace[]): Trace | undefined {
  return trace?.find((item) => item.step === step);
}

function stateOf(step: string, trace?: Trace[]): NodeState {
  const event = eventOf(step, trace);
  if (event === undefined) return "idle";
  if (event.verdict === "pass") return "passed";
  if (event.verdict === "fail") return "blocked";
  return "skipped";
}

const NODE: Record<NodeState, { circle: string; label: string }> = {
  idle: { circle: "border-line bg-surface-2 text-muted", label: "text-muted" },
  active: { circle: "border-accent bg-accent/15 text-accent", label: "text-accent" },
  passed: { circle: "border-passed/50 bg-passed/10 text-passed", label: "text-passed" },
  blocked: { circle: "border-blocked/70 bg-blocked/10 text-blocked", label: "text-blocked" },
  skipped: { circle: "border-line bg-surface-2 text-muted", label: "text-muted" },
};

const STATE_WORD: Record<NodeState, string> = {
  idle: "idle",
  active: "active",
  passed: "passed",
  blocked: "blocked",
  skipped: "skipped",
};

export function Pipeline({
  running,
  activeIndex,
  trace,
  compact = false,
}: {
  running: boolean;
  activeIndex: number;
  trace?: Trace[];
  compact?: boolean;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const { target, setTarget } = useHighlight();

  useEffect(() => {
    const node = rowRef.current;
    if (node === null) return;
    const measure = () => setRowWidth(node.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const states = STEPS.map((step, index): NodeState =>
    running
      ? index < activeIndex
        ? "passed"
        : index === activeIndex
          ? "active"
          : "idle"
      : stateOf(step.id, trace),
  );
  const done = states.filter((state) => state === "passed").length;
  const blockedIndex = states.findIndex((state) => state === "blocked");
  const blockedEvent = blockedIndex >= 0 ? eventOf(STEPS[blockedIndex]?.id ?? "", trace) : undefined;
  const tokenX = ((activeIndex + 0.5) / STEPS.length) * rowWidth - 4;

  return (
    <div className="relative min-w-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="shrink-0 text-[12px] text-secondary">Pipeline</p>
        {blockedEvent !== undefined ? (
          <p className="min-w-0 truncate text-right font-mono text-[10px] text-blocked" title={blockedEvent.code}>
            <span className="font-sans text-[11px] text-secondary">
              {STEPS[blockedIndex]?.label} ·{" "}
            </span>
            {blockedEvent.code}
          </p>
        ) : (
          <p className="text-[12px] text-muted">
            {done}/{STEPS.length} passed
          </p>
        )}
      </div>
      <div className={`relative ${compact ? "pt-1" : "pt-2"}`}>
        <div ref={rowRef} className="relative grid grid-cols-4 gap-y-5 md:grid-cols-8">
          {STEPS.map((step, index) => {
            const state = states[index] ?? "idle";
            const tone = NODE[state];
            const hot = isStepHot(target, step.id);
            return (
              <div
                key={step.id}
                onMouseEnter={() => setTarget({ kind: "step", id: step.id })}
                onMouseLeave={() => setTarget(null)}
                className="relative flex min-w-0 flex-col items-center gap-1.5"
              >
                {index < STEPS.length - 1 ? (
                  <span className="absolute left-1/2 top-[18px] hidden h-px w-full bg-line md:block" aria-hidden>
                    <span
                      className={`absolute inset-y-0 left-0 w-full origin-left bg-accent transition-transform duration-500 ease-in-out ${
                        state === "passed" ? "scale-x-100" : "scale-x-0"
                      }`}
                    />
                  </span>
                ) : null}
                <div
                  className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border text-[12px] transition-colors duration-200 ${tone.circle} ${
                    hot ? "ring-2 ring-accent/50 ring-offset-2 ring-offset-surface" : ""
                  }`}
                >
                  {state === "passed" ? (
                    <Check size={14} strokeWidth={2} />
                  ) : state === "blocked" ? (
                    <X size={14} strokeWidth={2} />
                  ) : state === "skipped" ? (
                    <Minus size={14} strokeWidth={2} />
                  ) : (
                    <span>{index + 1}</span>
                  )}
                </div>
                <span className={`text-[11.5px] leading-none ${hot ? "text-accent" : tone.label}`}>{step.label}</span>
                <span className={`text-[10px] leading-none ${tone.label} opacity-80`}>
                  {STATE_WORD[state]}
                </span>
              </div>
            );
          })}
        </div>
        {running ? (
          <span
            className={`pipeline-token absolute hidden md:block ${compact ? "top-[18px]" : "top-[22px]"}`}
            style={{ transform: `translateX(${tokenX}px)` }}
            aria-hidden
          />
        ) : null}
      </div>
    </div>
  );
}

export const PIPELINE_STEPS = STEPS;
