import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { UniswapVerifyResult } from "../../../src/browser";
import { captured, type Attack, type Payload } from "../lib/captured";
import { DEFAULT_FIELDS, runVerifier, type EditableFields } from "../lib/verifier";
import { isFieldHot, isStepHot } from "../lib/highlight";
import { Pipeline, PIPELINE_STEPS } from "./Pipeline";
import { DiffTable } from "./DiffTable";
import { Prov } from "./Provenance";
import { LiveInspector } from "./Inspector";
import { Corners } from "./Drafting";
import { HighlightProvider, useHighlight } from "./Highlight";
import { AttackReel } from "./AttackReel";
import { PayloadTable } from "./PayloadTable";
import { diffDecoded } from "../lib/decodedDiff";

type Selection = { kind: "raw" } | { kind: "hardened" } | { kind: "attack"; id: string };

interface RunState {
  selection: Selection;
  calldata: string;
  decoded: Payload["decoded"] | Attack["decoded"];
  result: UniswapVerifyResult;
  fields: EditableFields;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const HERO_STATS = [
  { label: "checks per payload", value: "8" },
  { label: "attacks blocked", value: "9/9" },
  { label: "parity comparisons · 0 mismatches", value: "264" },
  { label: "signing calls", value: "0" },
];

function verdictLabel(result: UniswapVerifyResult): string {
  return result.ok ? "Allows" : result.code;
}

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

function TracePanel({ result }: { result: UniswapVerifyResult }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const { target, setTarget } = useHighlight();

  useEffect(() => {
    const node = scrollRef.current;
    if (node === null || pausedRef.current) return;
    node.scrollTo({ top: node.scrollHeight, behavior: "smooth" });
  }, [result.trace.length]);

  return (
    <div
      ref={scrollRef}
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
      className="scroll-thin mt-3 max-h-48 overflow-y-auto rounded-field bg-bg p-1.5"
    >
      <div className="space-y-0.5">
        {result.trace.map((event) => {
          const hot = isStepHot(target, event.step);
          return (
            <div
              key={`${event.step}-${event.ts}`}
              onMouseEnter={() => setTarget({ kind: "step", id: event.step })}
              onMouseLeave={() => setTarget(null)}
              className={`trace-row flex items-start gap-2.5 rounded-field px-2 py-1.5 text-[11.5px] transition-colors ${
                hot ? "bg-accent/[0.09]" : "hover:bg-surface-2"
              }`}
            >
              <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full" aria-hidden>
                <span
                  className={`block h-1.5 w-1.5 rounded-full ${
                    event.verdict === "pass"
                      ? "bg-passed"
                      : event.verdict === "fail"
                        ? "bg-blocked"
                        : "bg-idle"
                  }`}
                />
              </span>
              <span className="w-20 shrink-0 capitalize text-secondary">{event.step}</span>
              <span
                className={`shrink-0 font-mono text-[11px] ${
                  event.verdict === "fail"
                    ? "text-blocked"
                    : event.verdict === "pass"
                      ? "text-passed"
                      : "text-muted"
                }`}
              >
                {event.code ?? event.verdict}
              </span>
              {event.details !== undefined ? (
                <span className="min-w-0 truncate text-muted" title={JSON.stringify(event.details)}>
                  {JSON.stringify(event.details)}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TamperedFieldDiff({ run, attack }: { run: RunState; attack: Attack }) {
  const changed = diffDecoded(captured.hardened.decoded, run.decoded);
  const first = changed[0];
  const injected =
    first !== undefined
      ? `${first.field}: ${first.after.length > 0 ? first.after : "[]"}`
      : attack.apiQuote !== undefined
        ? `apiQuote.amountOut: ${attack.apiQuote.amountOut}`
        : "calldata bytes";
  const reason = run.result.ok ? "OK" : run.result.code;

  return (
    <div
      aria-label="Tampered field diff"
      className="mt-4 border-l-2 border-blocked/50 py-1 pl-3 font-mono text-[11px] leading-relaxed"
    >
      <div className="flex gap-3">
        <span className="w-16 shrink-0 text-muted">expected</span>
        <span className="min-w-0 truncate text-secondary" title={attack.expected}>
          {attack.expected}
        </span>
      </div>
      <div className="flex gap-3">
        <span className="w-16 shrink-0 text-muted">injected</span>
        <span className="min-w-0 truncate text-blocked" title={injected}>
          {injected}
        </span>
      </div>
      <div className="flex gap-3">
        <span className="w-16 shrink-0 text-muted">reason</span>
        <span className={run.result.ok ? "text-passed" : "text-blocked"}>{reason}</span>
      </div>
    </div>
  );
}

/**
 * The single rebuilt field. Switching to the hardened payload strikes the empty
 * array through in red and types the derived floor in green (200ms).
 */
function FloorDiff({ kind }: { kind: "raw" | "hardened" }) {
  const floor = captured.hardened.decoded.minHopPriceX36.join(", ");
  return (
    <div key={kind} className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono text-[11px] text-secondary">minHopPriceX36</span>
        <span className="text-[11px] text-muted">
          {kind === "raw" ? "missing in the API payload" : "derived from minAmountOut / amountIn"}
        </span>
      </div>
      <div className="mt-2 space-y-1 font-mono text-[11px] leading-relaxed">
        <p className={kind === "hardened" ? "strike-line w-fit text-blocked" : "w-fit text-blocked"}>
          []
        </p>
        {kind === "hardened" ? (
          <p className="type-line max-w-full break-all text-passed">[{floor}]</p>
        ) : (
          <p className="text-muted">not injected</p>
        )}
      </div>
    </div>
  );
}

function VerdictPanel({
  run,
  selection,
  running,
  activeStep,
  onRunValid,
  onSelect,
}: {
  run: RunState | null;
  selection: Selection;
  running: boolean;
  activeStep: number;
  onRunValid: () => void;
  onSelect: (selection: Selection) => void;
}) {
  const attackById = new Map(captured.attacks.map((attack) => [attack.id, attack]));
  const attack =
    selection.kind === "attack" &&
    run?.selection.kind === "attack" &&
    run.selection.id === selection.id
      ? attackById.get(selection.id)
      : undefined;
  const result = run?.result;
  const passed = result?.trace.filter((event) => event.verdict === "pass").length ?? 0;
  const total = PIPELINE_STEPS.length;
  const failed = result?.trace.filter((event) => event.verdict === "fail").length ?? 0;
  const sourceLabel = attack
    ? `Attack · ${attack.label}`
    : selection.kind === "raw"
      ? "Raw API payload"
      : "Hardened payload";

  return (
    <div className="relative min-w-0 rounded-panel border border-line bg-surface">
      <Corners />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="flex items-center gap-2.5">
          <p className="text-[12px] text-secondary">Selected payload</p>
          <Prov kind="SIMULATED" meta="identical backend module" />
        </div>
        <div className="flex items-center gap-1 rounded-control border border-line bg-bg p-0.5">
          {(["raw", "hardened"] as const).map((kind) => {
            const active = selection.kind === kind;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onSelect({ kind })}
                className={`rounded-field px-2.5 py-1 text-[12px] transition-colors ${
                  active
                    ? kind === "raw"
                      ? "bg-blocked/10 text-blocked"
                      : "bg-accent/10 text-accent"
                    : "text-secondary hover:text-primary"
                }`}
              >
                {kind === "raw" ? "Raw" : "Hardened"}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-5 p-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className="text-[12px] text-secondary">{sourceLabel}</p>
            <div className="mt-1.5 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              {result === undefined ? (
                <span className="text-[28px] text-muted">—</span>
              ) : (
                <span
                  key={`${verdictLabel(result)}-${run?.calldata.slice(0, 10)}`}
                  className={`animate-verdict inline-flex items-center gap-2 text-[30px] font-semibold leading-none tracking-[-0.02em] ${
                    result.ok ? "text-passed" : "text-blocked"
                  }`}
                >
                  {result.ok ? (
                    <ShieldCheck size={24} strokeWidth={1.75} />
                  ) : (
                    <ShieldAlert size={24} strokeWidth={1.75} />
                  )}
                  {verdictLabel(result)}
                </span>
              )}
              {attack ? (
                <span className="text-[12px] text-secondary">
                  expected <span className="font-mono text-secondary">{attack.expected}</span>
                </span>
              ) : null}
            </div>
            {result !== undefined && !result.ok ? (
              <p className="reason-fade mt-2 max-w-2xl break-words text-[12.5px] leading-relaxed text-secondary">
                {result.details}
              </p>
            ) : (
              <p className="mt-2 text-[12.5px] text-secondary">
                Every guardrail check ran against this exact calldata.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onRunValid}
            disabled={running}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-accent/40 bg-accent/10 px-3.5 py-2 text-[13px] font-medium text-accent transition-colors hover:bg-accent/15 disabled:opacity-50"
          >
            <Play size={13} strokeWidth={1.75} />
            Run valid
          </button>
        </div>

        <div className="border-t border-line pt-5">
          <Pipeline running={running} activeIndex={activeStep} trace={result?.trace} />
        </div>

        {attack !== undefined && run !== null ? (
          <TamperedFieldDiff run={run} attack={attack} />
        ) : (
          <FloorDiff kind={selection.kind === "raw" ? "raw" : "hardened"} />
        )}

        <details className="group border-t border-line pt-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[12.5px] text-secondary transition-colors hover:text-primary">
            <ChevronDown
              size={14}
              strokeWidth={1.75}
              className="transition-transform group-open:rotate-180"
            />
            Verification trace
            <span className="text-muted">
              {passed}/{total} passed{failed > 0 ? ` · ${failed} blocked` : ""}
            </span>
          </summary>
          {result === undefined ? (
            <p className="mt-3 rounded-field bg-bg px-3 py-2 text-[12px] text-muted">No run yet</p>
          ) : (
            <TracePanel result={result} />
          )}
        </details>
      </div>
    </div>
  );
}

function AttackConsole({
  selection,
  running,
  onRunAttack,
}: {
  selection: Selection;
  running: boolean;
  onRunAttack: (attack: Attack) => void;
}) {
  return (
    <div className="mt-8 overflow-hidden rounded-panel border border-line bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
        <h3 className="text-[14px] font-medium text-primary">Attack console</h3>
        <p className="text-[12px] text-muted">One click, one violation</p>
      </div>
      <div className="grid gap-2 p-4 sm:grid-cols-3">
        {captured.attacks.map((item) => {
          const active = selection.kind === "attack" && selection.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onRunAttack(item)}
              disabled={running}
              className={`flex min-h-[64px] flex-col items-start justify-center gap-1 rounded-control border px-3 py-2 text-left transition-colors disabled:opacity-50 ${
                active
                  ? "border-blocked/50 bg-blocked/10"
                  : "border-line bg-surface-2 hover:border-blocked/35 hover:bg-blocked/[0.06]"
              }`}
            >
              <span className="text-[12.5px] text-primary">{item.label}</span>
              <span className="font-mono text-[10px] text-muted">{item.expected}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Field({
  label,
  fieldId,
  value,
  onChange,
  mono = false,
  wide = false,
}: {
  label: string;
  fieldId: string;
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
  wide?: boolean;
}) {
  const { target, setTarget } = useHighlight();
  const hot = isFieldHot(target, fieldId);
  return (
    <label
      className={`block min-w-0 rounded-field px-1.5 py-1 transition-colors ${
        hot ? "bg-accent/[0.08]" : ""
      } ${wide ? "sm:col-span-2" : ""}`}
      onMouseEnter={() => setTarget({ kind: "field", id: fieldId })}
      onMouseLeave={() => setTarget(null)}
    >
      <span className="mb-1 block text-[12px] text-secondary">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        title={value}
        autoComplete="off"
        className={`w-full min-w-0 rounded-field border border-line bg-surface-2 px-2.5 py-1.5 text-primary outline-none transition-colors focus:border-accent/50 ${
          mono ? "font-mono text-[10.5px]" : "text-[12px]"
        }`}
      />
    </label>
  );
}

function MandatePanel({
  fields,
  setFields,
  onReset,
}: {
  fields: EditableFields;
  setFields: (updater: (previous: EditableFields) => EditableFields) => void;
  onReset: () => void;
}) {
  const changed = (key: keyof EditableFields) => (value: string) =>
    setFields((previous) => ({ ...previous, [key]: value }));

  return (
    <div className="min-w-0 rounded-panel border border-line bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3.5">
        <h3 className="text-[14px] font-medium text-primary">Editable mandate</h3>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 text-[12px] text-secondary transition-colors hover:text-primary"
        >
          <RotateCcw size={11} strokeWidth={1.75} />
          Reset
        </button>
      </div>
      <div className="grid gap-2 p-3 sm:grid-cols-2">
        <Field fieldId="maxAmountIn" label="maxAmountIn (USDC base)" value={fields.maxAmountIn} onChange={changed("maxAmountIn")} />
        <Field fieldId="minAmountOut" label="minAmountOut (WETH wei)" value={fields.minAmountOut} onChange={changed("minAmountOut")} />
        <Field fieldId="recipient" label="recipient" value={fields.recipient} onChange={changed("recipient")} mono />
        <Field fieldId="tokenIn" label="tokenIn" value={fields.tokenIn} onChange={changed("tokenIn")} mono />
        <Field fieldId="tokenOut" label="tokenOut" value={fields.tokenOut} onChange={changed("tokenOut")} mono />
        <Field fieldId="feeTiers" label="fee tiers" value={fields.feeTiers} onChange={changed("feeTiers")} />
        <Field fieldId="deadline" label="deadline (unix)" value={fields.deadline} onChange={changed("deadline")} wide />
        <Field fieldId="dailyCap" label="daily cap" value={fields.dailyCap} onChange={changed("dailyCap")} />
        <Field fieldId="spentToday" label="spent today" value={fields.spentToday} onChange={changed("spentToday")} />
      </div>

      <div className="border-t border-line p-4">
        <h3 className="text-[13px] font-medium text-primary">No keys in the browser</h3>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-secondary">
          This console imports the verifier only. It never asks for a private key, never signs,
          and never broadcasts.
        </p>
        <div className="mt-3 grid grid-cols-2 divide-x divide-line border-t border-line pt-3">
          <div className="pr-3">
            <p className="text-[12px] text-secondary">Signing calls</p>
            <p className="mt-0.5 text-[16px] font-medium text-primary">0</p>
          </div>
          <div className="pl-3">
            <p className="text-[12px] text-secondary">Broadcast calls</p>
            <p className="mt-0.5 text-[16px] font-medium text-primary">0</p>
          </div>
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
          The build scan also fails on any private key or API key in dist.
        </p>
      </div>
    </div>
  );
}

export function Guardrail() {
  const [fields, setFields] = useState<EditableFields>(DEFAULT_FIELDS);
  const [rawResult, setRawResult] = useState<UniswapVerifyResult | null>(null);
  const [hardenedResult, setHardenedResult] = useState<UniswapVerifyResult | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [selection, setSelection] = useState<Selection>({ kind: "hardened" });
  const [running, setRunning] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const stepTimer = useRef<number | null>(null);

  const clearStepTimer = useCallback(() => {
    if (stepTimer.current !== null) {
      window.clearInterval(stepTimer.current);
      stepTimer.current = null;
    }
  }, []);

  const execute = useCallback(
    async (nextSelection: Selection, nextFields: EditableFields, apiQuoteAmountOut?: string) => {
      clearStepTimer();
      setSelection(nextSelection);
      setRunning(true);
      setActiveStep(0);
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const stepMs = reduceMotion ? 40 : 500;
      const travelMs = reduceMotion ? 320 : (PIPELINE_STEPS.length - 1) * stepMs + 500;
      let step = 0;
      stepTimer.current = window.setInterval(() => {
        step = Math.min(step + 1, PIPELINE_STEPS.length - 1);
        setActiveStep(step);
      }, stepMs);

      const attack = nextSelection.kind === "attack"
        ? captured.attacks.find((item) => item.id === nextSelection.id)
        : undefined;
      const payload =
        nextSelection.kind === "raw"
          ? captured.raw
          : nextSelection.kind === "hardened"
            ? captured.hardened
            : attack;
      if (payload === undefined) return;

      try {
        const [result] = await Promise.all([
          runVerifier({
            calldata: payload.calldata,
            fields: nextFields,
            ...(apiQuoteAmountOut !== undefined ? { apiQuoteAmountOut } : {}),
          }),
          delay(travelMs),
        ]);
        setRun({ selection: nextSelection, calldata: payload.calldata, decoded: payload.decoded, result, fields: nextFields });
        if (nextSelection.kind === "raw") setRawResult(result);
        if (nextSelection.kind === "hardened") setHardenedResult(result);
      } catch (error) {
        const failure: UniswapVerifyResult = {
          ok: false,
          code: "DECODE_FAILED" as never,
          details: error instanceof Error ? error.message : String(error),
          trace: [],
          diagnostics: [],
        };
        setRun({ selection: nextSelection, calldata: payload.calldata, decoded: payload.decoded, result: failure, fields: nextFields });
      } finally {
        clearStepTimer();
        setActiveStep(PIPELINE_STEPS.length);
        setRunning(false);
      }
    },
    [clearStepTimer],
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      runVerifier({ calldata: captured.raw.calldata, fields: DEFAULT_FIELDS }),
      runVerifier({ calldata: captured.hardened.calldata, fields: DEFAULT_FIELDS }),
    ]).then(([raw, hardened]) => {
      if (cancelled) return;
      setRawResult(raw);
      setHardenedResult(hardened);
      setRun({
        selection: { kind: "hardened" },
        calldata: captured.hardened.calldata,
        decoded: captured.hardened.decoded,
        result: hardened,
        fields: DEFAULT_FIELDS,
      });
    });
    return () => {
      cancelled = true;
      clearStepTimer();
    };
  }, [clearStepTimer]);

  const runAttack = (attack: Attack) => {
    void execute(
      { kind: "attack", id: attack.id },
      fields,
      attack.apiQuote?.amountOut,
    );
  };

  return (
    <HighlightProvider>
      <div className="space-y-24">
        <section className="grid gap-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-start">
          <div className="min-w-0">
            <p className="text-[13px] text-secondary">
              Inherited MandateFleet pre-sign calldata verification &amp; ENSv2 layer · Sepolia
            </p>
            <h2 className="mt-3 max-w-[18ch] text-[clamp(32px,4.4vw,46px)] font-semibold leading-[1.04] tracking-[-0.03em] text-primary">
              The payload the chain accepts is not the one you signed.
            </h2>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-secondary">
              Universal Router 2.1.2 supports per-hop price floors. The Trading API returned them
              empty — which disables that check on-chain. MandateFleet rebuilds that one field and
              verifies the exact calldata before the agent signs. VeriGate keeps this guardrail
              behind the identity gate, unchanged.
            </p>
            <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-4 sm:divide-x sm:divide-line">
              {HERO_STATS.map((stat, index) => (
                <div key={stat.label} className={`min-w-0 ${index > 0 ? "sm:pl-5" : ""}`}>
                  <p className="text-[44px] font-semibold leading-none tracking-[-0.03em] text-primary tabular-nums xl:text-[50px]">
                    {stat.value}
                  </p>
                  <p className="mt-2 text-[12px] leading-snug text-secondary">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
          <AttackReel />
        </section>

        <section>
          <SectionHead title="The two payloads" aside="Raw from /v1/swap · hardened in the browser" />
          <div className="mt-6">
            <PayloadTable
              raw={{ ...captured.raw, verdict: rawResult ?? captured.raw.verdict }}
              hardened={{ ...captured.hardened, verdict: hardenedResult ?? captured.hardened.verdict }}
            />
          </div>
          <p className="mt-4 max-w-3xl text-[12.5px] leading-relaxed text-muted">
            On a single-hop route this floor is redundant with amountOutMin. It becomes load-bearing
            on multi-hop routes. We enforce it uniformly and fail closed.
          </p>
        </section>

        <section>
          <SectionHead title="Calldata" aside="Hex, runtime decoder, reference decoder" />
          <div className="mt-6">
            <LiveInspector />
          </div>
        </section>

        <section>
          <SectionHead title="Verifier run" aside="Eight checks, fail closed" />
          <div className="mt-6 grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
            <VerdictPanel
              run={run}
              selection={selection}
              running={running}
              activeStep={activeStep}
              onRunValid={() => void execute({ kind: "hardened" }, fields)}
              onSelect={(next) => void execute(next, fields)}
            />
            <MandatePanel
              fields={fields}
              setFields={setFields}
              onReset={() => {
                setFields(DEFAULT_FIELDS);
                void execute({ kind: "hardened" }, DEFAULT_FIELDS);
              }}
            />
          </div>
          <AttackConsole selection={selection} running={running} onRunAttack={runAttack} />
        </section>

        {run !== null && run.selection.kind === "attack" ? (
          <section>
            <SectionHead title="Payload diff" aside="Hardened vs tampered" />
            <div className="mt-6 grid gap-8 lg:grid-cols-2">
              <div className="min-w-0">
                <DiffTable before={captured.hardened.decoded} after={run.decoded} />
              </div>
              <div className="min-w-0">
                <p className="text-[12.5px] text-secondary">Tampered calldata</p>
                <pre className="scroll-thin mt-2.5 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-field bg-surface p-3 font-mono text-[10px] leading-relaxed text-secondary">
                  {run.calldata}
                </pre>
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </HighlightProvider>
  );
}
