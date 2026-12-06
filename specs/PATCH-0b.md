# PATCH #0b — VeriGate Phase 1 gates and two-pass order

Status: **PHASE 1 / STEP C ONLY**. This patch authorises read-only identity work, the
pre-mint agent card, and a hard pause before any Concordium transaction is broadcast.
There is no Step D broadcast in this patch.

## Non-negotiable environment

- Network: `CONCORDIUM_NETWORK=testnet` from `.env`.
- Default branch: `main` (not `master`).
- Pages base: `https://vektorg.github.io/verigate/`.
- Public card path: `https://vektorg.github.io/verigate/cards/v1.json` (and later
  `.../cards/v2.json`).
- `.nojekyll` lives at `ui/public/.nojekyll` so Pages serves JSON and files beginning
  with `_` verbatim.
- `AGENT_PRIVATE_KEY` is AGENT_A:
  `0x55e6b3638fF4191dC5824120103Ebe90aA2388f6`.
- `CONCORDIUM_SIGNING_KEY` is read from `.env` only. It must never be printed, committed,
  included in evidence, or allowed into `ui/dist`.
- Do not push. The operator pushes and verifies Pages before any broadcast.

## Gate G0 — environment and MCP

G0 passes only when all of the following are true:

1. `@concordium/web-sdk` is installed and the existing NodeNext ESM build still works.
2. `npx tsc --noEmit` passes.
3. `npm test` passes, including all 161 pre-existing tests and the new offline
   `tests/ccd/*` tests.
4. `.env` supplies `CONCORDIUM_NETWORK=testnet`, `CONCORDIUM_ACCOUNT`,
   `CONCORDIUM_SIGNING_KEY`, `GRPC_ENDPOINT`, `MCP_BASE`, and `AGENT_PRIVATE_KEY`;
   scripts validate presence without printing values.
5. The MCP JSON-RPC client reaches the endpoint and parses `tools/call` content.
6. Read-only calls may retry on `429`/`Retry-After`; submitted transactions are never
   automatically retried.

## Gate G1 — read-only chain identity

G1 is read-only. It sends **no transaction**. G1 passes only when:

1. The Concordium testnet gRPC v2 connection succeeds.
2. The account balance is printed. Expected value is approximately `20,000 CCD`.
3. The account has a TESTNET identity credential; the credential count and credential
   type are printed, never key material.
4. The testnet genesis hash is printed.
5. `caipPrefix = "ccd:" + first32hex(genesis)` is printed and asserted to **not** equal
   the mainnet value `9dd9ca4d19e9393877d2c44b70f89acb`.
6. Idempotency is checked with `agent_of` and `agents_by_owner`; existing registrations
   are reported and never duplicated.
7. `specs/concordium-tools.json` is the only schema source. The script prints the exact
   target contract, receive name, and schema for:
   - `build_register`
   - `build_set_agent_uri`
   - `build_set_agent_wallet`
   - `build_cis8_canonical_bytes`
   - `build_cis8_register`
   and explains how `external_reference` is attached to CIS-8004.

## Gate G1 results are recorded

`specs/DECISIONS.md` must record, with a UTC timestamp:

- account balance and credential presence (no key or signature material);
- genesis hash and derived `caipPrefix`;
- the mainnet-prefix inequality assertion;
- idempotency lookup results;
- exact contract index/subindex and receive names used by the MCP builders;
- any tool or schema that is unavailable.

## Step C — pre-mint card pass (first pass)

This is the first of two distinct card passes. It runs **before** the agent NFT exists.

1. Call `build_agent_card` with `token_id: null` (no token address yet), honest skills, and
   real reachable URLs under `https://vektorg.github.io/verigate/` and
   `https://github.com/vektorG/verigate`; the badge is inside `capabilities.extensions`.
2. Set the card's first-pass ERC-8004 fields exactly: `x402Support: false` and
   `active: true`. `tokenAddress` remains `null` inside the Concordium badge params.
3. Write the exact canonical bytes to `ui/public/cards/v1.json`.
4. Print the expected SHA-256 of those exact served bytes.
5. Commit the card and its hash. Do not pin it on chain yet.

**Two-pass order (mandatory):**

```text
PASS 1  build_agent_card (token_id null) -> ui/public/cards/v1.json -> hash(v1)
PAUSE   operator pushes; verify https://vektorg.github.io/verigate/cards/v1.json
        serves the exact bytes and the live SHA-256 equals hash(v1)
PASS 2  register -> mint -> read token_id/token_address
        build_agent_badge/build_agent_card with the real token_id -> ui/public/cards/v2.json
        -> hash(v2) -> setAgentURI(agent_uri, hash(v2))
```

Pass 1 is never used as the final on-chain card once the token exists. Pass 2 is the
only card whose hash may be pinned after mint.

## Hard stop before Step D

After Step C:

- Run `npm test`, `npx tsc --noEmit`, `npm --prefix ui run build`, and
  `node scripts/scan-ui-build.mjs`.
- Print the full G0/G1 outputs and the `v1.json` SHA-256.
- **STOP.** Do not broadcast `register`, `setAgentURI`, `setAgentWallet`, CIS-8, or any
  other transaction until the operator has pushed `v1.json`, verified it live, and
  explicitly authorised Step D.

## Secret-leak gate

`scripts/scan-ui-build.mjs` must fail if any of the following appear in `ui/dist`:

- `CONCORDIUM_SIGNING_KEY` or its value;
- `CONCORDIUM_ACCOUNT` key material (the public account is allowed only if intentionally
  public);
- any `.env` secret value;
- private-key-shaped literals assigned to key-like names.

The scan must continue to reject the existing forbidden variables and Node-only modules.
