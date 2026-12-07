import { Download, ExternalLink, FileJson, FileSpreadsheet } from "lucide-react";
import { ccdProvenance } from "../data/ccd-provenance";
import { shortAddress, shortHash } from "../lib/format";
import { CopyButton, Prov } from "./Provenance";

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
  return iso.replace("T", " ").replace("Z", " UTC").slice(0, 23);
}

function verdictTone(code: string): string {
  if (code === "IDENTITY_VERIFIED") return "text-live-emerald";
  if (code === "IDENTITY_REVOKED") return "text-danger-rose";
  return "text-warning-amber";
}

export function Audit() {
  const audit = ccdProvenance.audit;

  return (
    <article className="flex flex-col gap-6 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-6 lg:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-sm text-dark-primary">
            EU AI ACT ARTICLE 12 JOURNAL · SHA-256 MERKLE ANCHOR
          </span>
          <h2 className="font-headline text-headline-lg-mobile text-dark-on-surface md:text-headline-lg">
            Audit (Art. 12)
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Prov kind="RECORDED" meta={ccdProvenance.sources.auditJson} />
          <span className="rounded-sm border border-live-emerald bg-dark-surface-container-lowest px-3 py-1 font-mono text-mono-sm text-live-emerald">
            readback {audit.anchor.readbackStatus}
          </span>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-mono-sm text-dark-on-surface-variant">
            ON-CHAIN MERKLE ROOT ({audit.anchor.metadataKey})
          </span>
          <code className="truncate font-mono text-mono-md text-dark-on-surface">
            {audit.merkleRoot}
          </code>
        </div>
        <span className="font-mono text-mono-sm text-dark-primary">
          Anchor: {shortHash(audit.anchor.txHash)}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">CONTRACT</p>
          <p className="mt-1 font-mono text-mono-md text-dark-on-surface">{audit.anchor.contract}</p>
        </div>
        <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">METADATA KEY</p>
          <p className="mt-1 break-all font-mono text-mono-md text-dark-on-surface">
            {audit.anchor.metadataKey}
          </p>
        </div>
        <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">ENTRIES</p>
          <p className="mt-1 font-mono text-mono-md tabular-nums text-dark-on-surface">
            {audit.entryCount}
          </p>
        </div>
        <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">REGULATION</p>
          <p className="mt-1 font-mono text-mono-md text-dark-on-surface">{audit.regulation}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
        <span className="flex items-center gap-1.5">
          <a
            href={audit.anchor.ccdscanUrl}
            target="_blank"
            rel="noreferrer"
            title={audit.anchor.txHash}
            className="inline-flex min-w-0 items-center gap-1 break-all font-mono text-mono-md text-dark-on-surface hover:text-accent hover:underline"
          >
            {shortHash(audit.anchor.txHash)}
            <ExternalLink size={10} strokeWidth={1.5} className="shrink-0" />
          </a>
          <CopyButton value={audit.anchor.txHash} />
          <span className="font-mono text-mono-sm text-dark-outline">CCDScan</span>
        </span>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => download("audit-article12.json", audit.rawJson, "application/json")}
            className="inline-flex items-center gap-1.5 rounded border border-dark-outline-variant bg-dark-surface-container-low px-3 py-1.5 font-label text-label-lg text-dark-on-surface transition-colors duration-state-change hover:border-dark-outline hover:bg-dark-surface-container"
          >
            <FileJson size={13} strokeWidth={1.75} />
            Download Article 12 JSON
            <Download size={11} strokeWidth={1.75} className="text-dark-outline" />
          </button>
          <button
            type="button"
            onClick={() => download("audit-article12.csv", audit.rawCsv, "text/csv")}
            className="inline-flex items-center gap-1.5 rounded border border-dark-outline-variant bg-dark-surface-container-low px-3 py-1.5 font-label text-label-lg text-dark-on-surface transition-colors duration-state-change hover:border-dark-outline hover:bg-dark-surface-container"
          >
            <FileSpreadsheet size={13} strokeWidth={1.75} />
            Download Article 12 CSV
            <Download size={11} strokeWidth={1.75} className="text-dark-outline" />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-dark-outline-variant bg-dark-surface-container font-mono text-mono-sm text-dark-on-surface-variant">
              <th className="px-4 py-3 font-medium">TIMESTAMP</th>
              <th className="px-4 py-3 font-medium">AGENT</th>
              <th className="px-4 py-3 font-medium">EVM KEY</th>
              <th className="px-4 py-3 font-medium">VERDICT</th>
              <th className="px-4 py-3 font-medium">SIGNING</th>
              <th className="px-4 py-3 font-medium">ENTRY HASH</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dark-outline-variant/60 font-mono text-mono-md tabular-nums">
            {audit.entries.map((entry) => (
              <tr key={entry.entryHash}>
                <td className="whitespace-nowrap px-4 py-3 text-dark-on-surface-variant">
                  {formatTimestamp(entry.timestamp)}
                </td>
                <td className="px-4 py-3 text-dark-on-surface">#{entry.agentTokenId}</td>
                <td className="px-4 py-3 text-dark-on-surface">
                  <span className="inline-flex items-center gap-1.5">
                    {shortAddress(entry.signingEvmAddress)}
                    <CopyButton value={entry.signingEvmAddress} />
                  </span>
                </td>
                <td className={`px-4 py-3 ${verdictTone(entry.identityVerdictCode)}`}>
                  {entry.identityVerdictCode}
                </td>
                <td className="px-4 py-3 text-dark-on-surface-variant">{entry.signingCalls}</td>
                <td className="px-4 py-3 text-dark-on-surface-variant">
                  <span className="inline-flex items-center gap-1.5">
                    {shortHash(entry.entryHash)}
                    <CopyButton value={entry.entryHash} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="font-body text-body-md leading-relaxed text-dark-on-surface-variant">
        The root is stored as UTF-8 ASCII hex at{" "}
        <span className="font-mono text-mono-md text-dark-on-surface">{audit.anchor.metadataKey}</span>
        . The CSV and JSON downloads are the exact exported strings committed in{" "}
        <span className="font-mono text-mono-md text-dark-on-surface">
          {ccdProvenance.sources.auditCsv.sourceFile}
        </span>
        .
      </p>
    </article>
  );
}
