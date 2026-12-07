/**
 * EU AI Act Article 12 audit journal and deterministic Merkle anchoring.
 *
 * Everything here is pure and offline. The canonical form is key-sorted JSON,
 * so the same entry always produces the same SHA-256 hash regardless of object
 * insertion order.
 */

import { createHash } from "node:crypto";

export const ARTICLE12_REGULATION = "EU AI Act Article 12" as const;

export interface AuditEntry {
  id: string;
  timestamp: string;
  regulation: typeof ARTICLE12_REGULATION;
  agentTokenId: string;
  tokenAddress: string;
  concordiumOwner: string;
  namespace: string;
  signingEvmAddress: string;
  mandateHash: string;
  identityVerdictCode: string;
  identityAllowed: boolean;
  swapVerdict: string | null;
  signingCalls: number;
  txHash: string | null;
  /** SHA-256 of the canonical entry without this field. */
  entryHash: string;
}

export type AuditEntryInput = Omit<AuditEntry, "entryHash">;

export interface AuditAnchorMeta {
  contract: string;
  tokenId: string;
  metadataKey: string;
  txHash: string | null;
  ccdscanUrl: string | null;
}

export interface Article12Export {
  regulation: typeof ARTICLE12_REGULATION;
  generatedAt: string;
  entryCount: number;
  merkleRoot: string;
  anchor: AuditAnchorMeta;
  entries: AuditEntry[];
}

export interface MerkleProofStep {
  position: "left" | "right";
  hash: string;
}

export interface MerkleProof {
  index: number;
  leaf: string;
  root: string;
  siblings: MerkleProofStep[];
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

function sortJson(value: unknown): JsonValue {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("cannot canonicalise a non-finite number");
    return value;
  }
  if (Array.isArray(value)) return value.map((entry) => sortJson(entry));
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, JsonValue> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined) continue;
      sorted[key] = sortJson(entry);
    }
    return sorted;
  }
  throw new Error(`cannot canonicalise value of type ${typeof value}`);
}

/** Compact, key-sorted JSON used for entry hashing. */
export function canonicalAuditJson(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function entryWithoutHash(entry: AuditEntryInput | AuditEntry): AuditEntryInput {
  const { entryHash: _ignored, ...rest } = entry as AuditEntry;
  return rest;
}

/** SHA-256 over the canonical key-sorted entry with `entryHash` removed. */
export function computeEntryHash(entry: AuditEntryInput | AuditEntry): string {
  return sha256Hex(canonicalAuditJson(entryWithoutHash(entry)));
}

export function createAuditEntry(input: AuditEntryInput): AuditEntry {
  return { ...input, entryHash: computeEntryHash(input) };
}

export function verifyEntryHash(entry: AuditEntry): boolean {
  return computeEntryHash(entry) === entry.entryHash;
}

function normaliseHash(hash: string): string {
  const normalised = hash.replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalised)) {
    throw new Error(`expected a 32-byte hex hash, got ${hash.length} characters`);
  }
  return normalised;
}

function hashPair(left: string, right: string): string {
  return sha256Hex(Buffer.concat([Buffer.from(left, "hex"), Buffer.from(right, "hex")]));
}

function merkleLevels(leaves: string[]): string[][] {
  if (leaves.length === 0) throw new Error("cannot build a Merkle tree with no leaves");
  const levels: string[][] = [leaves.map(normaliseHash)];
  while ((levels[levels.length - 1] as string[]).length > 1) {
    const current = levels[levels.length - 1] as string[];
    const next: string[] = [];
    for (let index = 0; index < current.length; index += 2) {
      const left = current[index] as string;
      const right = current[index + 1] ?? left;
      next.push(hashPair(left, right));
    }
    levels.push(next);
  }
  return levels;
}

/** Deterministic binary SHA-256 Merkle root over every entryHash. */
export function computeAuditMerkleRoot(entries: readonly AuditEntry[]): string {
  const levels = merkleLevels(entries.map((entry) => entry.entryHash));
  return (levels[levels.length - 1] as string[])[0] as string;
}

export function generateMerkleProof(
  entries: readonly AuditEntry[],
  index: number,
): MerkleProof {
  if (!Number.isInteger(index) || index < 0 || index >= entries.length) {
    throw new Error(`Merkle proof index ${index} is out of range`);
  }
  const levels = merkleLevels(entries.map((entry) => entry.entryHash));
  const siblings: MerkleProofStep[] = [];
  let cursor = index;

  for (let level = 0; level < levels.length - 1; level += 1) {
    const nodes = levels[level] as string[];
    const isRight = cursor % 2 === 1;
    const siblingIndex = isRight ? cursor - 1 : cursor + 1;
    const sibling = nodes[siblingIndex] ?? (nodes[cursor] as string);
    siblings.push({ position: isRight ? "left" : "right", hash: sibling });
    cursor = Math.floor(cursor / 2);
  }

  return {
    index,
    leaf: (entries[index] as AuditEntry).entryHash,
    root: computeAuditMerkleRoot(entries),
    siblings,
  };
}

/**
 * Recompute the root from a leaf and its sibling path. Accepts either the full
 * proof object or just its sibling steps.
 */
export function verifyMerkleProof(
  entryHash: string,
  proof: MerkleProof | readonly MerkleProofStep[],
  root: string,
): boolean {
  try {
    const steps = Array.isArray(proof) ? proof : (proof as MerkleProof).siblings;
    let current = normaliseHash(entryHash);
    for (const step of steps) {
      current =
        step.position === "left"
          ? hashPair(step.hash, current)
          : hashPair(current, step.hash);
    }
    return current === normaliseHash(root);
  } catch {
    return false;
  }
}

export function exportArticle12Json(
  entries: readonly AuditEntry[],
  anchorMeta: AuditAnchorMeta,
  generatedAt: string = new Date().toISOString(),
): Article12Export {
  return {
    regulation: ARTICLE12_REGULATION,
    generatedAt,
    entryCount: entries.length,
    merkleRoot: computeAuditMerkleRoot(entries),
    anchor: { ...anchorMeta },
    entries: entries.map((entry) => ({ ...entry })),
  };
}

const CSV_HEADERS = [
  "id",
  "timestamp",
  "regulation",
  "agentTokenId",
  "tokenAddress",
  "concordiumOwner",
  "namespace",
  "signingEvmAddress",
  "mandateHash",
  "identityVerdictCode",
  "identityAllowed",
  "swapVerdict",
  "signingCalls",
  "txHash",
  "entryHash",
] as const;

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text) || /^\s|\s$/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** RFC-4180 CSV with CRLF row separators and a header row. */
export function exportArticle12Csv(entries: readonly AuditEntry[]): string {
  const rows: string[] = [CSV_HEADERS.join(",")];
  for (const entry of entries) {
    rows.push(CSV_HEADERS.map((header) => csvCell(entry[header])).join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}
