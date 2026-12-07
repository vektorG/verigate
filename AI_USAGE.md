# AI Usage

## Tools used

- **OpenCode / DeepSeek V4.1 Flash** — scaffolding, implementation, tests, and documentation
  under human direction.
- No other AI tools were used for TASK #0.

## Human direction

- The human supplied the full TASK #0 specification, including the exact file list,
  ReasonCode strings, hard rules R1–R10, mandatory tests, and acceptance criteria.
- The human required offline-only fixtures, no network calls in unit tests, version guards,
  and small granular commits.

## Per-file notes

| File | AI contribution |
| --- | --- |
| `specs/TASK-00.md` | Transcribed from the human-provided task text verbatim. |
| `specs/DECISIONS.md` | Human/AI joint design log; AI drafted entries from implementation choices. |
| `src/config.ts` | AI wrote constants and version guard from the task's address table. |
| `src/types.ts` | AI translated the spec's data model and ReasonCode list into zod schemas. |
| `src/core/*` | AI implemented mandate, policy, calldata, verifier, ledger, and trace modules. |
| `scripts/readiness.ts` | AI implemented the network smoke checks. |
| `tests/*` | AI wrote deterministic fixtures and the required test matrix. |
| `AI_USAGE.md` | AI drafted from the session record. |

## TASK #1 — ENSv2 identity layer

### Tools used

- **OpenCode / DeepSeek V4.1 Flash** — ABI/constant discovery, pure encoder modules,
  unit tests, deployment/isolation scripts, on-chain execution, and documentation.
- Human direction supplied the authoritative `specs/TASK-01.md`, the Stage A approval,
  the G1–G4 gates, and the instruction to stop rather than blind-retry on unexpected
  reverts.

### Per-file notes

| File | AI contribution |
| --- | --- |
| `src/ens/addresses.ts` | AI transcribed the canonical Sepolia addresses and source URLs from the pinned docs. |
| `src/ens/dns.ts` | AI implemented `dnsEncode`, `namehash`, `labelhash`, and `ethLabel` from the pinned ABI/spec behavior. |
| `src/ens/erc7930.ts` | AI implemented the ERC-7930 codec to reproduce the documented mainnet/Sepolia vectors byte-exactly. |
| `src/ens/keys.ts` | AI implemented ENSIP-25/26/28/31 key builders with validation. |
| `src/ens/consent.ts` | AI implemented ENSIP-28 EIP-712 Consent signing/recovery. |
| `tests/erc7930.test.ts`, `dns.test.ts`, `keys.test.ts`, `consent.test.ts` | AI wrote the offline test matrix; no network calls. |
| `contracts/AgentRegistry.sol` | AI implemented the minimal registry from the spec, compiled with `solc` `evmVersion: "paris"`. |
| `scripts/ens-common.ts` | AI wrote clients, ABIs, state/evidence persistence, record builders, and read-back helpers. |
| `scripts/ens-deploy.ts` | AI wrote resumable Stage B/C/D stages (deploy, fund, commit, register, Phase A/B, evidence) with pre-broadcast simulations and G4 assertions. |
| `scripts/ens-verify.ts` | AI wrote the end-to-end acceptance verifier using viem and the Universal Resolver. |
| `deployments/11155111.json`, `data/ens-evidence.json` | AI generated from live chain receipts. |
| `specs/DECISIONS.md` | AI appended the Stage B/C/D execution record, G1/G2 values, and G4 results. |

## TASK #2 — Uniswap Trading API + pre-sign verification

### Tools used

- **OpenCode / DeepSeek V4.1 Flash** — OpenAPI/source discovery, zod schemas,
  6 RPS client, QuoterV2 eth_call, command/sentinel checks, verifier extension,
  offline tests, and the Stage A read-only execution.
- Human direction supplied the authoritative `specs/TASK-02.md`, the pinned
  Sepolia constants, R1–R15, and the instruction to stop before Stage B.

### Per-file notes

| File | AI contribution |
| --- | --- |
| `src/uniswap/api.ts` | AI transcribed the `/v1/quote` and `/v1/swap` schemas from the live OpenAPI document and validated them against real responses; implemented the 6 RPS limiter and quote-only retry policy. |
| `src/uniswap/quoter.ts` | AI implemented the QuoterV2 `quoteExactInputSingle` eth_call encoder/decoder and bps divergence helper. |
| `src/uniswap/commands.ts` | AI implemented the R4 allowlist, `MSG_SENDER`/`ADDRESS_THIS` resolution, effective-final-recipient computation, and `CONTRACT_BALANCE` rejection. |
| `src/uniswap/permit2.ts` | AI encoded both approval layers and the API `permitTransaction`/`permitData` validation helpers. |
| `src/uniswap/verify.ts` | AI extended the TASK #0 verifier with R5 envelope checks, exhaustive diagnostics, and the Stage A evidence summary. |
| `src/uniswap/execute.ts` | AI implemented the gated eth_call simulation and non-retried broadcast helper for Stage B. |
| `src/core/calldata.ts` | AI added the R4 command allowlist, sentinel resolution, fee-tier check, and `CONTRACT_BALANCE` guards while keeping TASK #0 tests green. |
| `scripts/task02-stage-a.ts` | AI implemented the Stage A runner; the only state-changing action is the required 20 USDC funding transfer. |
| `tests/uniswap/*.test.ts` | AI wrote the offline schema/client/quoter/commands/permit2/verifier tests using sanitized real fixtures. |
| `data/uniswap-evidence.json` | AI generated from the live Stage A run; no API key or headers are stored. |
| `specs/DECISIONS.md` | AI appended the STEP 0 schemas, `minHopPriceX36` source analysis, and the Stage A blocked verdict. |

## PATCH #2b — calldata hardening + Stage B/C

### Tools used

- **OpenCode / DeepSeek V4.1 Flash** — hardening module, exact-floor verifier
  fix, fee-tier revision, Stage B execution, offline attack runner, and evidence.
- Human direction supplied PATCH #2b, the exact floor formula, the factory
  requirement, and the Stage B/C acceptance criteria.

### Per-file notes

| File | AI contribution |
| --- | --- |
| `src/uniswap/harden.ts` | AI implemented the CATCH/HARDEN rebuild, exact single-hop floor, sequential multi-hop quote derivation, and field-level round-trip invariant. |
| `src/core/calldata.ts` | AI changed the floor check to the exact per-hop ceiling and widened the fee allowlist to `[100, 3000]`. |
| `src/uniswap/{verify,fallback}.ts` | AI updated the default fee allowlist; divergence uses the decoded route fee in the runner. |
| `src/config.ts` | AI recorded the official Sepolia V3 Factory and both WETH/USDC pool addresses. |
| `tests/uniswap/harden.test.ts` | AI added empty-to-non-empty, exact-floor, multi-hop, fail-closed, pass/block, and 1-wei rounding tests. |
| `tests/uniswap/fee.test.ts` | AI added route-fee and `[100,3000]` allowlist tests. |
| `scripts/task02-stage-b.ts` | AI implemented fresh quote/mandate, approvals, raw/hardened `eth_call`, hardened-only broadcast, balance/pool/ledger assertions. |
| `scripts/task02-stage-c.ts` | AI implemented all nine offline attacks with exact-code assertions and no broadcast. |
| `FEEDBACK.md` | AI wrote the Uniswap prize feedback using the required non-critical framing. |
| `data/uniswap-evidence.json` | AI merged the raw/hardened calldata, diffs, simulations, tx hashes, pools, balances, ledger, and attack verdicts. |

## TASK-01 — VeriGate identity gate

### Tools used

- **OpenCode / DeepSeek V4.1 Flash** — identity-gate design, offline provider mocks,
  pipeline wiring, tests, and the read-only live check script.

### Per-file notes

| File | AI contribution |
| --- | --- |
| `specs/TASK-01.md` | AI transcribed the human-provided identity-gate task; the inherited MandateFleet TASK-01 spec was preserved under `specs/mandatefleet/`. |
| `src/ccd/gate.ts` | AI implemented the strict `is_active` → `verify_agent_card` → `check_badge` → CIS-8 binding gate and the MCP-backed read provider. |
| `src/verigate/pipeline.ts` | AI made the identity gate mandatory before swap verification and counted EVM signing calls. |
| `src/core/verifier.ts`, `src/uniswap/verify.ts` | AI added the gate as an opt-in parameter so legacy callers and tests remain valid. |
| `tests/ccd/gate.test.ts` | AI wrote the offline happy-path and failure matrix, including 0-signing-call assertions. |
| `scripts/ccd-gate-check.ts` | AI wrote the read-only live check for AGENT_A and AGENT_B against agent 1834. |
| `data/ccd-evidence.json` | AI generated the live gate verdicts; no private key material is present. |

## TASK-02 — Article 12 audit, Merkle anchor, live revoke proof

### Tools used

- **OpenCode / DeepSeek V4.1 Flash** — audit schema, canonical hashing, Merkle tree and
  proofs, Article 12 exporters, counterparty badge helper, canary revoke and anchor
  scripts, offline tests, live testnet execution, and evidence.

### Per-file notes

| File | AI contribution |
| --- | --- |
| `specs/TASK-02.md` | AI transcribed the human-provided TASK-02 spec; the inherited MandateFleet TASK-02 spec was preserved under `specs/mandatefleet/`. |
| `src/ccd/audit.ts` | AI implemented deterministic key-sorted entry hashing, SHA-256 Merkle root/proof verification, Article 12 JSON, and RFC-4180 CSV. |
| `src/ccd/counterparty.ts` | AI implemented read-only account/token badge verdict normalisation and the MCP-backed provider. |
| `tests/ccd/audit.test.ts` | AI added canonical-hash, tamper, Merkle determinism/proof, exporter, and badge valid/missing tests. |
| `scripts/ccd-revoke-demo.ts` | AI registered canary `1979`, asserted it Active, revoked only that token, proved `IDENTITY_REVOKED`, guarded `1834`, and persisted evidence. |
| `scripts/ccd-audit-anchor.ts` | AI built the three-entry journal, anchored its root with `setMetadata`, confirmed `get_metadata`, and persisted the tx/readback. |
| `src/ccd/wallet.ts` | AI made finalisation polling tolerate a transient `transaction not found` without re-submitting. |
| `data/audit-article12.json`, `data/audit-article12.csv`, `data/ccd-evidence.json` | AI generated the committed artifacts; no private key material is present. |
