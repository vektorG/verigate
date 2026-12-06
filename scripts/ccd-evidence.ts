import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const EXPLORER_BASE = "https://testnet.ccdscan.io";
export const EVIDENCE_PATH = "data/ccd-evidence.json";

export function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) => {
      if (typeof entry === "bigint") return entry.toString();
      if (entry instanceof Uint8Array) return Buffer.from(entry).toString("hex");
      return entry;
    }),
  ) as unknown;
}

export function readEvidence(): Record<string, unknown> {
  if (!existsSync(EVIDENCE_PATH)) return {};
  return JSON.parse(readFileSync(EVIDENCE_PATH, "utf8")) as Record<string, unknown>;
}

export function writeEvidence(evidence: Record<string, unknown>): void {
  mkdirSync("data", { recursive: true });
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(jsonSafe(evidence), null, 2)}\n`, "utf8");
}

export function ccdscanUrl(transactionHash: string): string {
  const hash = transactionHash.replace(/^0x/i, "");
  return `${EXPLORER_BASE}/?dcount=1&dentity=transaction&dhash=${hash}`;
}

/** Persist a submitted transaction before waiting for finalisation. */
export function recordTransaction(
  key: string,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const evidence = readEvidence();
  evidence[key] = {
    ...(typeof evidence[key] === "object" && evidence[key] !== null
      ? (evidence[key] as Record<string, unknown>)
      : {}),
    ...fields,
    ccdscan_url:
      typeof fields.transaction_hash === "string"
        ? ccdscanUrl(fields.transaction_hash)
        : undefined,
  };
  writeEvidence(evidence);
  return evidence;
}

export function updateTransaction(key: string, fields: Record<string, unknown>): Record<string, unknown> {
  const evidence = readEvidence();
  const current =
    typeof evidence[key] === "object" && evidence[key] !== null
      ? (evidence[key] as Record<string, unknown>)
      : {};
  evidence[key] = { ...current, ...fields };
  writeEvidence(evidence);
  return evidence;
}
