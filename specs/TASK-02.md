# TASK-02 — EU AI Act Art. 12 Audit Log, On-Chain Merkle Anchor & Live Revoke Proof

VeriGate runs on two planes: Concordium is the identity and accountability plane and
Sepolia is the execution plane. This task adds a tamper-evident Article 12 audit
journal, anchors its Merkle root on the primary CIS-8004 agent `1834`, and proves the
`Revoke -> IDENTITY_REVOKED` path live on a disposable canary agent. The existing test
suite must stay green. Agent `1834` must remain `Active`.

## 1. Tamper-evident audit journal — `src/ccd/audit.ts`

Define a deterministic `AuditEntry` schema capturing every allow/block decision:

```ts
{
  id: string;
  timestamp: string;
  regulation: "EU AI Act Article 12";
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
  entryHash: string; // SHA-256 of the canonical key-sorted entry without entryHash
}
```

- Canonical hashing is key-sorted JSON, recursive, deterministic.
- `entryHash` is SHA-256 over the entry with `entryHash` removed.
- Mutating any field changes `entryHash` and therefore the Merkle root/proof.

Implement a deterministic binary SHA-256 Merkle tree over `entryHash[]`:

- `computeAuditMerkleRoot(entries)` returns a 64-character lowercase hex root.
- `generateMerkleProof(entries, index)` returns the sibling path.
- `verifyMerkleProof(entryHash, proof, root)` returns a boolean.
- Odd levels promote the final node unchanged; an empty list is rejected.

Exporters:

- `exportArticle12Json(entries, anchorMeta)` returns structured JSON with
  `regulation`, `generatedAt`, `entryCount`, `merkleRoot`, `anchor`
  (`contract`, `tokenId`, `metadataKey`, `txHash`, `ccdscanUrl`), and `entries`.
- `exportArticle12Csv(entries)` returns RFC-4180 CSV with CRLF line endings, a header
  row, and correct quote escaping.

## 2. Counterparty badge check — `src/ccd/counterparty.ts`

Add a read-only helper `checkCounterpartyAccount(accountOrToken, provider)` that uses
MCP `check_account_badges` for an account and `check_badge` for a badge token address.
It normalises the verdict into `{ input, kind, valid, badgeCount, reasons, raw }`.
`createMcpCounterpartyProvider(client)` wires it to the live MCP client. No transaction
surface is exposed.

## 3. Anchor the audit Merkle root on-chain — `scripts/ccd-audit-anchor.ts`

1. Build a real audit log from live VeriGate evidence: AGENT_A `IDENTITY_VERIFIED`,
   AGENT_B `KEY_NOT_BOUND`, and the live canary `IDENTITY_REVOKED` proof from step 4.
2. Compute the Merkle root and write `data/audit-article12.json` and
   `data/audit-article12.csv`.
3. Inspect `build_set_metadata`/`get_metadata` schemas in
   `specs/concordium-tools.json` before building. Call `build_set_metadata` on agent
   `1834` (`12802,0`) with key `verigate.audit.merkle_root` and the root as
   `value_hex`.
4. Sign with `CONCORDIUM_SIGNING_KEY`; G2 hygiene: live nonce, expiry `now + 300s`,
   print NRG/fee, await finalisation, never retry a broadcast.
5. Confirm with MCP `get_metadata` that the on-chain value equals the local root.
6. Persist tx hash, CCDScan link, metadata key, and Merkle root in
   `data/ccd-evidence.json`.

## 4. Live revoke proof on a disposable canary — `scripts/ccd-revoke-demo.ts`

Never call `CIS-8004.revoke` on `1834`.

1. Register a second disposable canary agent on `12802,0` with `CIS-8004.register`
   using `https://vektorg.github.io/verigate/cards/v1.json` and its SHA-256, per
   `build_register`; record `canary_token_id` + register tx hash.
2. Confirm `is_active(canary_token_id)` is `true`.
3. Inspect `build_revoke`, then sign, submit, and await finalisation of
   `CIS-8004.revoke` on `canary_token_id` only.
4. Confirm `is_active(canary_token_id)` is `false`.
5. Run `verifyIdentityGate` against `canary_token_id`; assert `allowed: false`,
   `code: "IDENTITY_REVOKED"`, `signingCalls: 0`.
6. Record token id, register tx, revoke tx, CCDScan links, and the live verdict in
   `data/ccd-evidence.json`.

## 5. Offline tests & validation

`tests/ccd/audit.test.ts` covers:

- canonical entry hashing and tamper detection;
- Merkle root determinism and valid/tampered proofs;
- Article 12 JSON and CSV formatting;
- counterparty badge check valid vs missing.

Run `npm test`, `npx tsc --noEmit`, `npm --prefix ui run build`, and
`node scripts/scan-ui-build.mjs`.

## Acceptance

- All previous tests plus the new offline tests pass.
- Canary register + revoke transactions finalised; live `IDENTITY_REVOKED` verdict.
- `setMetadata` transaction finalised and `get_metadata` readback equals the local root.
- `data/ccd-evidence.json`, `data/audit-article12.json`, and
  `data/audit-article12.csv` force-added.
- Agent `1834` remains `Active`; no private key is logged or committed.
