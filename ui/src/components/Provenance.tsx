import { useState } from "react";
import { ExternalLink, Copy, Check } from "lucide-react";
import type { ProvenanceMeta } from "../lib/captured";

export type ProvKind = "LIVE" | "RECORDED" | "SIMULATED";

const DOT: Record<ProvKind, string> = {
  LIVE: "bg-live-emerald",
  RECORDED: "bg-dark-outline",
  SIMULATED: "border border-dark-outline bg-transparent",
};

const TEXT: Record<ProvKind, string> = {
  LIVE: "text-live-emerald",
  RECORDED: "text-dark-on-surface-variant",
  SIMULATED: "text-dark-outline",
};

const WORD: Record<ProvKind, string> = {
  LIVE: "Real",
  RECORDED: "Recorded",
  SIMULATED: "Simulated",
};

/**
 * Data-honesty marker: one small dot + one word, once per panel. No border,
 * no icon noise. Real rows stay green and carry the external-link affordance.
 */
export function Prov({
  kind,
  meta,
  title,
}: {
  kind: ProvKind;
  meta?: ProvenanceMeta | string;
  title?: string;
}) {
  const label = typeof meta === "string" ? meta : meta?.sourceFile;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 font-mono text-mono-sm ${TEXT[kind]}`}
      title={title ?? label}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[kind]}`} />
      {WORD[kind]}
      {kind === "LIVE" ? <ExternalLink size={10} strokeWidth={1.5} aria-hidden /> : null}
    </span>
  );
}

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={value}
      aria-label={`Copy ${value}`}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
      className={
        label === undefined
          ? "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-dark-outline transition-colors hover:text-dark-on-surface"
          : "inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-1.5 font-mono text-mono-sm text-dark-on-surface-variant transition-colors hover:text-dark-on-surface"
      }
    >
      {copied ? <Check size={11} strokeWidth={2} /> : <Copy size={11} strokeWidth={1.5} />}
      {label === undefined ? null : <span>{copied ? "Copied" : label}</span>}
    </button>
  );
}

export function SourceLine({ meta }: { meta?: ProvenanceMeta }) {
  if (!meta) return null;
  return (
    <p className="mt-1 flex items-center gap-1 font-mono text-mono-sm text-dark-outline">
      <span className="min-w-0 truncate">
        {meta.sourceFile}
        {meta.txHash ? ` · ${shortHash(meta.txHash)}` : ""}
      </span>
      {meta.txHash ? (
        <>
          <span title={meta.txHash} className="sr-only">
            {meta.txHash}
          </span>
          <CopyButton value={meta.txHash} />
        </>
      ) : null}
    </p>
  );
}

export function shortHash(hash: string): string {
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}
