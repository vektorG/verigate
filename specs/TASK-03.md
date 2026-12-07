# TASK-03 — VeriGate Console (Concordium Identity Gate, Revoke Proof & Art. 12 Audit UI)

VeriGate runs on two planes: Concordium is the identity and accountability plane and
Sepolia is the execution plane. This task turns the read-only console into the VeriGate
console: it leads with the identity gate, shows the live revoke proof, renders the
EU AI Act Article 12 audit journal and its on-chain Merkle anchor, and keeps the
inherited MandateFleet calldata guardrail and ENSv2 evidence available. The existing
206 tests must stay green. No transaction is broadcast and no private key may be logged
or committed. Nothing is pushed.

## Design & honesty constraints

- Preserve the restrained, high-craft dark console aesthetic. No generic neon gradients,
  flashy AI badges, or cluttered cards.
- Fully rebrand the console from `MandateFleet` to **VeriGate** (navbar title, page
  `<title>`, hero headline and subhead, footer) while honestly crediting the inherited
  MandateFleet pre-sign calldata verification and ENSv2 layer.
- Zero fake data or hardcoded placeholder hashes: every tx hash, token id, Merkle root,
  and audit entry shown in the UI must come from `scripts/export-ui-data.ts` reading
  `data/ccd-evidence.json`, `data/audit-article12.json`, and `data/audit-article12.csv`.
- The console stays read-only: no wallet, signing, approval, or broadcast path.

## 1. Extend provenance export — `scripts/export-ui-data.ts`

Read `data/ccd-evidence.json`, `data/audit-article12.json`, and
`data/audit-article12.csv` and emit a typed `ui/src/data/ccd-provenance.ts` alongside
the existing `captured.json`. It must contain:

- network info (`testnet`, `CIS-8004: 12802,0`, `CIS-8: 12801,0`, `caipPrefix`);
- primary agent `#1834` (`JyP9UgQ9qgJz4j5ahR1gb`, Active, card v2 URL + SHA-256,
  badge verdict, CIS-8 binding for `AGENT_A`);
- canary agent `#1979` (`JyP9XR6yuRdZNpXqrUJpy`, Revoked, register and revoke tx
  hashes plus CCDScan links);
- all live Concordium testnet transactions with clickable
  `https://testnet.ccdscan.io/...` links;
- the three live-backed identity-gate scenarios (authorized `AGENT_A`, unbound
  `AGENT_B`, revoked canary `#1979`) with their four checks, verdict code, reasons,
  snapshot and signing calls;
- Article 12 audit log entries, the Merkle root
  (`8ae3026ec58342371d41816263a514257fc3ad57ee235cc42757e4bb01fe3ffc`), the
  `setMetadata` anchor tx and CCDScan link, and the raw JSON/CSV export strings for
  browser download.

The exporter fails if a required field is missing. It copies values; it never invents
them. The generated module is committed for GitHub Pages.

## 2. VeriGate hero & navigation — `ui/src/*`

- Update the hero to lead with VeriGate's core thesis, e.g. *"No EVM signature without
  a live Concordium identity."*
- Show four static KPIs (no count-up animations):
  - Primary Agent `#1834 · Active`
  - `7 Live Concordium Txs`
  - `264/264 Decoder Parity`
  - `0 Signing Calls on Block`
- Add top-level navigation / anchor links so judges can jump directly to:
  1. **Identity Gate** (Concordium accountability plane — primary focus)
  2. **Audit (Art. 12)** (Merkle root plus downloadable JSON/CSV)
  3. **Calldata Guardrail** (inherited Sepolia Uniswap/ENS verification plane)
  4. **Evidence** (clickable Concordium CCDScan and Sepolia Etherscan receipts)

## 3. Interactive accountability gate section

- **Primary agent card & binding panel:** displays agent `#1834`
  (`JyP9UgQ9qgJz4j5ahR1gb`), Active status, a Verified-by-Concordium badge
  (`badge_valid`, `extension_conformant`, `verification_present`, `0 issues`), the
  `v2.json` SHA-256 match, and the CIS-8 binding
  (`AGENT_A 0x55e6…88f6` on `eip155:11155111` → Concordium owner `3zPcrW…jev1E`).
- **Interactive scenario switcher (three live-backed scenarios):**
  1. **Authorized (`AGENT_A` → `#1834`):** all four checks pass (`active`, `card`,
     `badge`, `binding`) → `IDENTITY_VERIFIED` → proceeds to the calldata verifier.
  2. **Unbound key (`AGENT_B` → `#1834`):** `owner_of_key` and
     `agent_by_external_reference` return `null` → `KEY_NOT_BOUND`,
     **Signing calls: 0**.
  3. **Revoked identity (canary `#1979`):** `is_active` returns `false` after the live
     `CIS-8004.revoke` → `IDENTITY_REVOKED`, **Signing calls: 0**, with a direct
     CCDScan link to revoke tx `0271c3eb…`.
- Each scenario shows the exact four-step pipeline status
  (`Active → Card Hash → Badge → CIS-8 Binding`), the verdict code, reasons, and
  `Signing calls: 0` on block.

## 4. EU AI Act Article 12 audit & on-chain Merkle anchor section

- Display the anchored Merkle root
  (`8ae3026ec58342371d41816263a514257fc3ad57ee235cc42757e4bb01fe3ffc`), contract
  `12802,0`, metadata key `verigate.audit.merkle_root`, readback status `MATCH`, and a
  clickable CCDScan link to the `setMetadata` tx `c1cf6834…`.
- Render the audit table (timestamp, agent, EVM key, verdict code, signing calls, entry
  hash).
- Provide working **Download Article 12 JSON** and **Download Article 12 CSV** buttons
  (client-side Blob download from the exported provenance data).

## 5. Final `README.md` polish

Structure the README for Concordium judges:

- **What VeriGate does:** cross-chain accountability gate (Concordium identity plane +
  Sepolia execution plane).
- **Live links:** GitHub Pages demo (`https://vektorg.github.io/verigate/`) and hosted
  agent card (`https://vektorg.github.io/verigate/cards/v2.json`).
- **Claim → Verify table:** every claim mapped to an exact file/line and a live
  `testnet.ccdscan.io` transaction link where applicable.
- **Path to mainnet:** exact config diff (`12802,0` → `10082,0`, `12801,0` → `10081,0`,
  testnet genesis → mainnet genesis, gRPC endpoint; zero Rust contract changes needed).
- **Honest limitations & pre-existing vs new:** explicitly state `x402Support: false`,
  the `setAgentWallet` ed25519/Base58 constraint (skipped, recorded), the
  `InvalidMetadata -7208` UTF-8 hex encoding finding, and a clear separation of the
  MandateFleet base versus the VeriGate Concordium modules.

## 6. Validation

- Update/add UI provenance tests (`ui/tests/provenance.test.ts`) asserting the
  Concordium provenance matches `data/ccd-evidence.json` and
  `data/audit-article12.json`, and that components embed no chain data by hand.
- Run and print full output for:
  - `npm run export:ui`
  - `npm test`
  - `npx tsc --noEmit`
  - `npm --prefix ui run build`
  - `node scripts/scan-ui-build.mjs`
- Commit granularly. Do not push.

## Acceptance

- [ ] Console navbar, page title, hero, subhead, and footer read VeriGate, with honest
      MandateFleet/ENSv2 credit.
- [ ] Four anchor targets exist and work: Identity Gate, Audit (Art. 12), Calldata
      Guardrail, Evidence.
- [ ] Identity gate shows agent `#1834` Active, badge verdict, card hash match, and the
      CIS-8 binding.
- [ ] Scenario switcher reproduces `IDENTITY_VERIFIED`, `KEY_NOT_BOUND`, and
      `IDENTITY_REVOKED` from exported evidence, each with four checks and 0 signing
      calls on block.
- [ ] Article 12 section shows the Merkle root, readback `MATCH`, CCDScan anchor link,
      audit table, and working JSON/CSV downloads.
- [ ] Every displayed Concordium value traces to the three committed data files through
      the exporter.
- [ ] All 206 existing tests remain green, plus the new provenance assertions.
- [ ] Typecheck, UI build, and build scan pass.
