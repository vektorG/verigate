# VeriGate console

Read-only React + Vite console for the VeriGate identity gate and the inherited
MandateFleet calldata verifier.

## What runs where

- `src/browser.ts` exports only pure modules. The UI imports this barrel, so the
  browser verdict is produced by the same pure-viem decoder and verifier code as the
  backend and tests.
- The canonical `@uniswap/universal-router-sdk` V2_1_2 decoder is a Node-only oracle.
  `tests/decoder-parity.node.test.ts` compares it field-for-field with the runtime
  decoder in CI over the mandatory corpus and deterministic fuzz payloads. It is
  never imported by `ui/` and never enters `ui/dist`; the SDK does not execute in the
  browser.
- `scripts/export-ui-data.ts` generates `src/data/captured.json` from
  `data/ens-evidence.json` and `data/uniswap-evidence.json`. Every generated
  value carries `{ sourceFile, txHash?, capturedAt }`.
- `src/lib/ens.ts` performs live, read-only Sepolia reads through a fallback pool
  (`ethereum-sepolia-rpc.publicnode.com` → `sepolia.drpc.org` → `1rpc.io/sepolia`)
  with retries and backoff. If every provider fails, the UI labels the recorded
  fallback `RECORDED — live RPC unavailable`; it is never shown as LIVE. No wallet
  client is created.
- No private key, API key, signing call, or broadcast path is bundled.

## Commands

```bash
npm run export:ui      # regenerate provenance data from evidence
npm run typecheck:ui   # root tsc + UI tsc
npm run build:ui       # Vite build + post-build secret/Node-builtin scan
npm run preview -w ui  # local preview at /verigate/
```

## Tests

- `tests/decoder-parity.node.test.ts` (Node-only) compares the runtime pure-viem
  decoder with the official SDK V2_1_2 decoder field-for-field: 24 mandatory corpus
  cases plus 240 deterministic generated payloads, 0 mismatches.
- `ui/tests/parity.test.ts` drives the UI entry point and the backend entry
  point over the happy payload and all nine attacks, requiring identical codes.
- `ui/tests/provenance.test.ts` proves every captured hash/value exists in a
  committed evidence file and that components embed no chain data.

## Deployment

`.github/workflows/pages.yml` builds, typechecks, tests, scans, and publishes
`ui/dist` to GitHub Pages at `/<repo>/`. Enable Pages with "GitHub Actions" as
the source and push to `master`.
