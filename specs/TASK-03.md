# TASK #3 — read-only verification console

Status: implemented and deployed to GitHub Pages on 2026-12-04.

The console is a public, read-only surface for the same fail-closed verifier that
the backend and tests use. It never holds a key, signs, approves, or broadcasts.

## Goal

Make the recorded Sepolia work inspectable without trusting a screenshot:

- show the raw and hardened payloads against the signed mandate;
- show the nine attacks and the exact reason code that stops each one;
- show the ENS identity/consent/resolver-isolation evidence;
- label every value as live, recorded, or simulated;
- prove that the browser verdict comes from the same code as the backend.

## Security boundaries

- **No wallet client.** The UI creates only a read-only viem public client.
- **No keys.** No private key, API key, seed phrase, or signing path is bundled.
- **No SDK in the browser.** `@uniswap/universal-router-sdk` is a Node/CI oracle
  only. The browser uses the pure-viem decoder.
- **No hand-typed chain data.** Generated values come from committed evidence
  files through `scripts/export-ui-data.ts`.
- **No silent live/recorded mix.** If every RPC provider fails, recorded values
  are explicitly badged `RECORDED — live RPC unavailable`, never `LIVE`.

## Browser-safe barrel

`src/browser.ts` exports only pure modules:

- `core/mandate.ts`, `core/policy.ts`, `core/calldata.ts`,
  `core/verifier.ts`, `core/trace.ts`;
- the pure Universal Router parser and command checks from
  `uniswap/commands.ts`;
- `uniswap/verify.ts` and `uniswap/harden.ts`;
- the pure ENS codecs (`ens/erc7930.ts`, `ens/dns.ts`, `ens/keys.ts`);
- shared types from `types.ts`.

It deliberately excludes `core/ledger.ts` (`node:fs`), `uniswap/api.ts`
(API key / network client), and anything that reads `.env` or the filesystem.
The UI imports this barrel so the browser verdict is produced by the same code
the backend and tests exercise.

## Provenance export

`scripts/export-ui-data.ts` generates `ui/src/data/captured.json` from:

- `data/ens-evidence.json`;
- `data/uniswap-evidence.json`.

Every generated value carries `{ sourceFile, txHash?, capturedAt }`. The script
re-runs the real verifier while exporting and fails if:

- the raw verdict drifts from the recorded verdict;
- the hardened payload no longer verifies;
- any attack returns a code different from its recorded expected code.

Nothing in the console is typed by hand.

## Console structure

Three tabs, addressable through the URL hash (`#guardrail`, `#fleet`,
`#evidence`):

### Guardrail

- Hero: `8` checks per payload, `9/9` attacks blocked, `264` parity comparisons
  with `0` mismatches, `0` signing calls. These numbers are static, so a
  screenshot or headless crawler never sees an intermediate animation frame.
- Raw vs hardened payload table.
- Calldata inspector with the runtime decoder and the recorded CI reference
  values.
- Pipeline trace and tamper diff for the selected payload.
- Attack console covering all nine recorded attacks.

### Fleet

- ENS-backed agents and their `agentId`, address, endpoint, consent, and
  resolver status.
- Values read live from Sepolia when RPC is healthy; otherwise the recorded
  snapshot is clearly badged.

### Evidence

- Recorded deployment, registration, approval, hardened swap, Phase A success,
  and Phase B revert transactions.
- Deduplicated rows with explorer links and provenance.

## Build security scan

`scripts/scan-ui-build.mjs` is a required post-build gate. It fails the build if
`ui/dist` contains:

- API-key or private-key variable names;
- Node-only modules (`node:fs`, `node:module`, `createRequire`);
- an unexplained 32-byte hex value not attributable to public evidence,
  generated data, or source constants;
- any literal secret read from `.env`;
- an SDK module import, `require`, vendored path, or
  `CommandParser.parseCalldata` reference.

The only allowed SDK mention is the human-readable “Reference decoder” label.

## GitHub Pages CI

`.github/workflows/pages.yml` runs on pushes to `master`:

1. `npm ci`;
2. regenerate provenance data (`npm run export:ui`);
3. typecheck backend and UI;
4. `npm test` (includes parity and provenance tests);
5. build the UI and run `scripts/scan-ui-build.mjs`;
6. upload and deploy `ui/dist` to GitHub Pages at `/mandate-fleet/`.

## Tests

- `ui/tests/parity.test.ts` drives the UI and backend entry points over the happy
  payload and all nine attacks, requiring identical verdict codes.
- `ui/tests/provenance.test.ts` proves every captured hash/value exists in a
  committed evidence file and that components embed no chain data.

## Implementation files

| File | Purpose |
| --- | --- |
| `src/browser.ts` | Browser-safe exports of the shared pure modules. |
| `scripts/export-ui-data.ts` | Evidence-to-UI provenance generator with verdict drift checks. |
| `ui/src/App.tsx` | Three tabs and hash routing. |
| `ui/src/components/Guardrail.tsx` | Payload, trace, diff, and attack console. |
| `ui/src/components/Fleet.tsx` | ENS-backed fleet view. |
| `ui/src/components/Evidence.tsx` | On-chain evidence table. |
| `ui/src/data/captured.json` | Generated provenance data (committed for Pages). |
| `scripts/scan-ui-build.mjs` | Build secret/Node-builtin/SDK gate. |
| `.github/workflows/pages.yml` | Build, test, scan, and Pages deploy. |

## Related commits

- `b7e3869` — verifier made browser-safe without SDK or Node built-ins.
- `ee0a2be` — browser barrel and provenance export.
- `79232a1` — Guardrail, Fleet, and Evidence console.
- `5d720d1` — UI/backend parity and provenance tests; build secret gate.
- `4733964` — GitHub Pages CI.
- `cb4e282` — realistic 10 USDC daily-cap default.
- `08fbc65` — provenance, checks, and Pages documentation.

## Acceptance

- [x] The console is read-only: no key, wallet, signing, approval, or broadcast.
- [x] `src/browser.ts` exposes only pure modules.
- [x] Provenance is generated from committed evidence, not hand-typed.
- [x] Guardrail, Fleet, and Evidence tabs exist and are hash-addressable.
- [x] The build scan rejects secrets, Node built-ins, and SDK module references.
- [x] GitHub Pages CI builds, tests, scans, and deploys.
- [x] UI and backend verdict codes are identical for the happy payload and all
  nine attacks.
