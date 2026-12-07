# TASK-01 — VeriGate Identity Gate (pre-sign accountability check)

Concordium is the identity and accountability plane; Sepolia is the execution plane.
This task adds a deterministic identity gate that must run **before** any EVM swap
signature can be produced, and wires it into the VeriGate pipeline as a mandatory
pre-sign step. The existing 179 tests must stay green. No transaction is broadcast in
this task. Agent `1834` stays `Active` on testnet for TASK-02 and judge verification.

## 1. Repo identity cleanup (non-breaking)

- `package.json` `"name"` changes from `"mandate-fleet"` to `"verigate"`; scripts and
  dependencies stay intact.
- `README.md` top header/intro introduces **VeriGate** explicitly and documents what
  was inherited from MandateFleet versus what was built for VeriGate.

## 2. Identity Gate — `src/ccd/gate.ts`

Input:

```ts
{
  signingEvmAddress,
  signingPublicKeyHex,
  agentTokenId,
  namespace: "eip155:11155111"
}
```

plus an injectable read-only provider backed by `src/ccd/mcp.ts` for live calls and by
mocks for offline tests.

Checks run in strict order and always return:

```ts
{ allowed: boolean, code: IdentityVerdictCode, reasons: string[], snapshot: IdentitySnapshot }
```

1. `is_active(agentTokenId) === true` — otherwise `IDENTITY_REVOKED`.
2. `verify_agent_card` returns `match: true` — otherwise `CARD_HASH_MISMATCH`.
3. `check_badge` returns `badge_valid: true && extension_conformant: true &&
   verification_present: true && issues.length === 0` — otherwise `BADGE_INVALID`.
4. CIS-8 binding:
   - `owner_of_key` for `(namespace, "secp256k1-uncompressed", signingPublicKeyHex)`
     is `Active` and its owner equals the agent's Concordium owner account;
   - `agent_by_external_reference` resolves to `agentTokenId`.
   Otherwise `KEY_NOT_BOUND`.

All four pass → `{ allowed: true, code: "IDENTITY_VERIFIED", ... }`.

## 3. Pipeline integration

- `verifyIdentityGate` is a mandatory step in `src/verigate/pipeline.ts`.
- Identity failure aborts immediately with **0 EVM signing calls** (`signingCalls === 0`).
- Legacy verifier entry points accept the gate as an **opt-in** parameter, so existing
  MandateFleet call signatures and tests remain valid.

## 4. Tests and read-only live verification

`tests/ccd/gate.test.ts` covers, offline:

- happy path `IDENTITY_VERIFIED` → proceeds to swap verification;
- revoked agent → `IDENTITY_REVOKED`, 0 signing calls;
- card hash mismatch → `CARD_HASH_MISMATCH`, 0 signing calls;
- invalid badge / non-empty issues → `BADGE_INVALID`, 0 signing calls;
- unbound EVM key → `KEY_NOT_BOUND`, 0 signing calls;
- wrong owner / mismatched `agent_by_external_reference` → `KEY_NOT_BOUND`, 0 signing
  calls.

`scripts/ccd-gate-check.ts` is read-only against Concordium testnet (no transaction):

- AGENT_A `0x55e6b3638fF4191dC5824120103Ebe90aA2388f6` against agent `1834` →
  `IDENTITY_VERIFIED`;
- AGENT_B derived from `AGENT_B_PRIVATE_KEY` in `.env` against agent `1834` →
  `KEY_NOT_BOUND` with 0 signing calls;
- results saved to `data/ccd-evidence.json` (force-added because `data/` is ignored).

## 5. Validation

`npm test`, `npx tsc --noEmit`, `npm --prefix ui run build`,
`node scripts/scan-ui-build.mjs`, and the full live output of
`scripts/ccd-gate-check.ts`. Commit granularly. Do not push.

## Hard constraints

- Never log or commit private keys.
- Do not broadcast `CIS-8004.revoke` on agent `1834`.
- Do not push; the operator pushes.
