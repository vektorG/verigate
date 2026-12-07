import type { ReactNode } from "react";
import { Ban, Check, ExternalLink, ShieldCheck } from "lucide-react";
import type { Payload } from "../lib/captured";
import { shortHash } from "../lib/format";
import { CopyButton, Prov } from "./Provenance";

function ChainCall({ payload }: { payload: Payload }) {
  return (
    <div className="min-w-0">
      <p className="inline-flex items-center gap-1.5 text-[13px] text-primary">
        <Check size={13} strokeWidth={2} className="text-passed" />
        {payload.chainCall}
      </p>
      <p className="mt-0.5 text-[12px] text-muted">eth_call simulation</p>
    </div>
  );
}

function Verdict({ payload }: { payload: Payload }) {
  const blocked = !payload.verdict.ok;
  return (
    <div className="min-w-0">
      <p
        className={`inline-flex items-center gap-1.5 text-[13px] font-medium ${
          blocked ? "text-blocked" : "text-passed"
        }`}
      >
        {blocked ? <Ban size={13} strokeWidth={2} /> : <ShieldCheck size={13} strokeWidth={2} />}
        {blocked ? "Blocks" : "Allows"}
      </p>
      <p className={`mt-0.5 break-words text-[12px] ${blocked ? "text-blocked/80" : "text-muted"}`}>
        {blocked ? payload.verdict.code : "all 8 checks pass"}
      </p>
    </div>
  );
}

function Floor({ payload }: { payload: Payload }) {
  const values = payload.decoded.minHopPriceX36;
  const empty = values.length === 0;
  return (
    <p
      className={`break-all font-mono text-[11px] leading-relaxed ${empty ? "text-blocked" : "text-passed"}`}
      title={empty ? "[]" : values.join(", ")}
    >
      {empty ? "[]" : `[${values.join(", ")}]`}
    </p>
  );
}

function Broadcast({ payload }: { payload: Payload }) {
  if (payload.txHash && payload.explorer) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
        <a
          href={payload.explorer}
          target="_blank"
          rel="noreferrer"
          title={payload.txHash}
          className="inline-flex min-w-0 items-center gap-1 truncate text-secondary transition-colors hover:text-primary"
        >
          <span className="truncate">{shortHash(payload.txHash)}</span>
          <ExternalLink size={10} strokeWidth={1.5} className="shrink-0" />
        </a>
        <CopyButton value={payload.txHash} />
      </span>
    );
  }
  return <p className="text-[12px] text-muted">Never signed or sent</p>;
}

/**
 * Raw and hardened payloads side by side. Static content, so it uses row
 * dividers rather than a panel border.
 */
export function PayloadTable({ raw, hardened }: { raw: Payload; hardened: Payload }) {
  const rows: { label: string; raw: ReactNode; hardened: ReactNode }[] = [
    { label: "Chain call", raw: <ChainCall payload={raw} />, hardened: <ChainCall payload={hardened} /> },
    { label: "Guardrail verdict", raw: <Verdict payload={raw} />, hardened: <Verdict payload={hardened} /> },
    { label: "minHopPriceX36", raw: <Floor payload={raw} />, hardened: <Floor payload={hardened} /> },
    { label: "Broadcast", raw: <Broadcast payload={raw} />, hardened: <Broadcast payload={hardened} /> },
    {
      label: "Source",
      raw: (
        <Prov kind="RECORDED" meta={raw.provenance} />
      ),
      hardened: <Prov kind="RECORDED" meta={hardened.provenance} />,
    },
  ];

  return (
    <div>
      <div className="hidden gap-x-6 border-b border-line py-2.5 text-[12px] text-secondary sm:grid sm:grid-cols-[160px_minmax(0,1fr)_minmax(0,1fr)]">
        <span>Field</span>
        <span>Raw payload</span>
        <span>Hardened payload</span>
      </div>
      {rows.map((row) => (
        <div
          key={row.label}
          className="grid gap-x-6 gap-y-2 border-b border-line py-3.5 last:border-b-0 sm:grid-cols-[160px_minmax(0,1fr)_minmax(0,1fr)]"
        >
          <span className="text-[12.5px] text-secondary">{row.label}</span>
          <div className="min-w-0">
            <p className="mb-1 text-[11px] text-muted sm:hidden">Raw</p>
            {row.raw}
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-[11px] text-muted sm:hidden">Hardened</p>
            {row.hardened}
          </div>
        </div>
      ))}
    </div>
  );
}
