import { Download, ExternalLink, FileJson, FileSpreadsheet } from "lucide-react";
import { ccdProvenance } from "../data/ccd-provenance";
import { shortAddress, shortHash } from "../lib/format";
import { CopyButton, Prov } from "./Provenance";
import { Corners } from "./Drafting";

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

function download(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatTimestamp(iso: string): string {
  return iso.replace("T", " ").replace("Z", " UTC");
}

function verdictTone(code: string): string {
  if (code === "IDENTITY_VERIFIED") return "text-passed";
  if (code === "IDENTITY_REVOKED") return "text-blocked";
  return "text-secondary";
}

export function Audit() {
  const audit = ccdProvenance.audit;

  return (
    <div className="space-y-10">
      <SectionHead
        title="Audit (Art. 12)"
        aside="EU AI Act Article 12 journal · SHA-256 Merkle anchor"
      />

      <div className="relative min-w-0 rounded-panel border border-line bg-surface">
        <Corners />
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-[12px] text-secondary">On-chain Merkle anchor</p>
            <p className="mt-1 break-all font-mono text-[12.5px] leading-relaxed text-primary">
              {audit.merkleRoot}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-field border border-passed/30 bg-passed/10 px-2 py-1 text-[11px] text-passed">
              <span className="h-1.5 w-1.5 rounded-full bg-passed" />
              readback {audit.anchor.readbackStatus}
            </span>
            <Prov kind="RECORDED" meta={ccdProvenance.sources.auditJson} />
          </div>
        </div>

        <div className="grid gap-0 sm:grid-cols-2 sm:divide-x sm:divide-line">
          <div className="min-w-0 p-5">
            <div className="grid grid-cols-[126px_minmax(0,1fr)] gap-3 py-1.5 text-[12px]">
              <span className="text-secondary">Contract</span>
              <span className="font-mono text-primary">{audit.anchor.contract}</span>
            </div>
            <div className="grid grid-cols-[126px_minmax(0,1fr)] gap-3 border-t border-line py-1.5 text-[12px]">
              <span className="text-secondary">Metadata key</span>
              <span className="break-all font-mono text-[11px] text-primary">
                {audit.anchor.metadataKey}
              </span>
            </div>
            <div className="grid grid-cols-[126px_minmax(0,1fr)] gap-3 border-t border-line py-1.5 text-[12px]">
              <span className="text-secondary">Entries</span>
              <span className="text-primary">{audit.entryCount}</span>
            </div>
            <div className="grid grid-cols-[126px_minmax(0,1fr)] gap-3 border-t border-line py-1.5 text-[12px]">
              <span className="text-secondary">Regulation</span>
              <span className="text-primary">{audit.regulation}</span>
            </div>
          </div>

          <div className="min-w-0 border-t border-line p-5 sm:border-t-0">
            <p className="text-[12px] text-secondary">setMetadata anchor</p>
            <span className="mt-1.5 flex items-center gap-1.5">
              <a
                href={audit.anchor.ccdscanUrl}
                target="_blank"
                rel="noreferrer"
                title={audit.anchor.txHash}
                className="inline-flex min-w-0 items-center gap-1 break-all font-mono text-[11px] text-primary hover:text-accent hover:underline"
              >
                {shortHash(audit.anchor.txHash)}
                <ExternalLink size={10} strokeWidth={1.5} className="shrink-0" />
              </a>
              <CopyButton value={audit.anchor.txHash} />
            </span>
            <p className="mt-1 text-[11.5px] text-muted">Concordium testnet · CCDScan</p>
            <p className="mt-3 break-all font-mono text-[10.5px] text-secondary">
              readback: {audit.anchor.readbackValue}
            </p>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() =>
                  download("audit-article12.json", audit.rawJson, "application/json")
                }
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-bg px-3 py-1.5 text-[12px] text-secondary transition-colors hover:border-accent/40 hover:text-primary"
              >
                <FileJson size={12} strokeWidth={1.75} />
                Download Article 12 JSON
                <Download size={11} strokeWidth={1.75} className="text-muted" />
              </button>
              <button
                type="button"
                onClick={() => download("audit-article12.csv", audit.rawCsv, "text/csv")}
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-bg px-3 py-1.5 text-[12px] text-secondary transition-colors hover:border-accent/40 hover:text-primary"
              >
                <FileSpreadsheet size={12} strokeWidth={1.75} />
                Download Article 12 CSV
                <Download size={11} strokeWidth={1.75} className="text-muted" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-panel border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="text-[14px] font-medium text-primary">Article 12 journal</h3>
          <p className="text-[12px] text-muted">
            {audit.entryCount} entries · each row is an allow/block decision
          </p>
        </div>
        <div className="hidden grid-cols-[minmax(0,1.25fr)_80px_minmax(0,1fr)_minmax(0,1.1fr)_74px_minmax(0,1fr)] gap-4 border-b border-line px-4 py-2 text-[11px] text-secondary lg:grid">
          <span>Timestamp</span>
          <span>Agent</span>
          <span>EVM key</span>
          <span>Verdict</span>
          <span>Signing</span>
          <span>Entry hash</span>
        </div>
        {audit.entries.map((entry) => (
          <div
            key={entry.entryHash}
            className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 lg:grid-cols-[minmax(0,1.25fr)_80px_minmax(0,1fr)_minmax(0,1.1fr)_74px_minmax(0,1fr)] lg:items-center"
          >
            <div className="col-span-2 min-w-0 lg:col-span-1">
              <p className="font-mono text-[11px] text-primary">
                {formatTimestamp(entry.timestamp)}
              </p>
              <p className="mt-0.5 break-all font-mono text-[10px] text-muted" title={entry.id}>
                {entry.id}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-muted lg:hidden">Agent</p>
              <p className="text-[12px] text-primary">#{entry.agentTokenId}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-muted lg:hidden">EVM key</p>
              <span className="flex items-center gap-1.5">
                <span
                  className="truncate font-mono text-[11px] text-secondary"
                  title={entry.signingEvmAddress}
                >
                  {shortAddress(entry.signingEvmAddress)}
                </span>
                <CopyButton value={entry.signingEvmAddress} />
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-muted lg:hidden">Verdict</p>
              <p className={`font-mono text-[11px] ${verdictTone(entry.identityVerdictCode)}`}>
                {entry.identityVerdictCode}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-muted lg:hidden">Signing calls</p>
              <p className="text-[12px] text-primary">{entry.signingCalls}</p>
            </div>
            <div className="col-span-2 min-w-0 lg:col-span-1">
              <p className="text-[11px] text-muted lg:hidden">Entry hash</p>
              <span className="flex items-center gap-1.5">
                <span
                  className="truncate font-mono text-[10.5px] text-secondary"
                  title={entry.entryHash}
                >
                  {shortHash(entry.entryHash)}
                </span>
                <CopyButton value={entry.entryHash} />
              </span>
            </div>
          </div>
        ))}
        <p className="border-t border-line px-4 py-2.5 text-[11.5px] leading-relaxed text-secondary">
          The root is stored as UTF-8 ASCII hex at{" "}
          <span className="font-mono text-[11px]">{audit.anchor.metadataKey}</span>. The CSV and
          JSON downloads are the exact exported strings committed in{" "}
          <span className="font-mono text-[11px]">{ccdProvenance.sources.auditCsv.sourceFile}</span>.
        </p>
      </div>
    </div>
  );
}
