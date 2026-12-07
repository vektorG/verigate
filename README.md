# VeriGate — Concordium identity & accountability gate for agent swaps

[Live demo](https://vektorg.github.io/verigate/) · Sepolia `11155111` + Concordium Testnet · [specs/DECISIONS.md](specs/DECISIONS.md)

VeriGate is a fail-closed pre-sign gate for autonomous agents. Before an EVM swap can be signed, VeriGate proves that the agent's Concordium identity is **Active**, that its off-chain card matches the on-chain hash, that its badge is valid, and that the EVM signing key is bound to the agent through CIS-8. Only then does the inherited MandateFleet calldata guardrail verify the executable payload against the owner's signed mandate. The live console is read-only — no keys, no signing, no broadcast.

### Inherited from MandateFleet vs built for VeriGate

**Inherited from MandateFleet (kept compatible):** the EIP-712 mandate model, the deterministic policy engine, Universal Router 2.1.2 calldata decoding, per-hop slippage-floor hardening, quote cross-checks, the pre-sign verifier, the daily-spend ledger, the browser-safe verifier barrel, and the read-only verification console. Legacy verifier signatures remain valid; identity enforcement is opt-in there.

**Built for VeriGate:** the Concordium CIS-8004 agent registration and card flow, two-pass card hashing, `setAgentURI`, the CIS-8 external-key binding, Concordium badge verification, the MCP/gRPC clients, and the mandatory identity gate. `src/ccd/gate.ts` runs `is_active` → `verify_agent_card` → `check_badge` → CIS-8 binding in strict order, and `src/verigate/pipeline.ts` makes that gate mandatory before swap verification. A failed identity check aborts with 0 EVM signing calls and `IDENTITY_REVOKED`, `CARD_HASH_MISMATCH`, `BADGE_INVALID`, or `KEY_NOT_BOUND`.

The original MandateFleet brief and implementation notes are preserved in [specs/mandatefleet/](specs/mandatefleet/).

## Problem

An autonomous agent can fail in ordinary ways: it can be wrong about the route, misread a quote, replay stale calldata, or act on a compromised instruction. Worse, the quoting and routing server is also in the trust path. `/v1/swap` returns calldata that the chain will accept, but “the chain accepts it” is not the same as “it matches what the owner authorised.”

On the recorded Sepolia route, the Uniswap Trading API returned `minHopPriceX36: []`. Universal Router 2.1.2 treats an empty array as “disable the per-hop price check.” For a single hop that is redundant with `amountOutMin`; on a multi-hop route it removes a real bound. MandateFleet rebuilds exactly that one field, verifies the whole payload against the signed mandate, and only then allows execution.

## Uniswap integration map

| File (permalink@`55b1eb2`) | Lines | What it does |
| --- | --- | --- |
| [`src/uniswap/api.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/api.ts#L14-L48) · [client](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/api.ts#L270-L316) | `L14-L48`, `L270-L316` | `/v1/quote` + `/v1/swap` client. Sends `x-universal-router-version: 2.1.2`, pins `protocols:["V3"]`, and enforces 6 RPS; quote reads retry, swaps never do. |
| [`src/uniswap/quoter.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/quoter.ts#L17-L136) | `L17-L136` | Independent `QuoterV2` `eth_call` quote and basis-point divergence check against the API quote. |
| [`src/uniswap/commands.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/commands.ts#L119-L360) | `L119-L360` | Pure-viem decode of `V3_SWAP_EXACT_IN` / `SWEEP`, `MSG_SENDER` / `ADDRESS_THIS` / `CONTRACT_BALANCE` sentinels, and effective recipient resolution. |
| [`src/uniswap/harden.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/harden.ts#L141-L516) | `L141-L516` | Rebuilds `minHopPriceX36` with exact BigInt floors and enforces the round-trip one-field invariant: every other field must stay byte-identical. |
| [`src/uniswap/verify.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/verify.ts#L119-L127) · [impl](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/verify.ts#L404-L647) | `L119-L127`, `L404-L647` | The 8-step verifier: mandate, policy, quote, envelope, decode, commands, calldata, slippage. First failure wins; reason codes are fail-closed. |
| [`src/uniswap/permit2.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/permit2.ts#L18-L158) | `L18-L158` | Encodes `USDC.approve(Permit2)` and `Permit2.approve(USDC, UR, amount, expiration)`, and validates API-supplied approval transactions. |
| [`src/uniswap/execute.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/uniswap/execute.ts#L43-L97) | `L43-L97` | Simulates with `eth_call` first; only a successful simulation may be broadcast. Broadcasts are never retried. |

### Contract addresses (Sepolia `11155111`)

| Contract | Address |
| --- | --- |
| Universal Router 2.1.2 | `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3` |
| QuoterV2 | `0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| Uniswap V3 Factory | `0x0227628f3F023bb0B980b67D528571c95c6DaC1c` |
| WETH/USDC pool, fee `100` | `0xFeEd501c2B21D315F04946F85fC6416B640240b5` |
| WETH/USDC pool, fee `3000` | `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50` |
| SwapRouter02 fallback | `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E` |

## ENS integration map

**The payment recipient is resolved from `mfleet-beta.eth` and verified against ENSIP-28 consent before entering the mandate.**

| ENSIP | Record | File@`55b1eb2` | Lines | Why it is load-bearing |
| --- | --- | --- | --- | --- |
| ENSIP-25 | `agent-registration[<ERC-7930 registry>][<agentId>]` | [`src/ens/keys.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/ens/keys.ts#L45-L58) | `L45-L58` | Ties the on-chain `AgentRegistry` identity (`agentId`) to the ENS name using a full ERC-7930 registry address, not a bare chain id. |
| ENSIP-26 | `agent-context`, `agent-endpoint[<protocol>]` | [`src/ens/keys.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/ens/keys.ts#L17-L26) | `L17-L26` | Publishes the agent’s context and endpoint (`web`, `mcp`, `a2a`) so the fleet display is backed by name records rather than UI constants. |
| ENSIP-28 | `accounts[<chain-id>]`, `accounts[<chain-id>][<account>]` + consent | [`src/ens/keys.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/ens/keys.ts#L77-L91) · [`src/ens/consent.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/ens/consent.ts#L11-L107) | `L77-L91` · `L11-L107` | Lists AGENT_B under `mfleet-beta.eth` and requires the account’s EIP-712 `Consent(node, accountChainId, account, expiresAt)` before the recipient enters the mandate. |
| ENSIP-31 | `payment-preference` | [`src/ens/keys.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/ens/keys.ts#L93-L103) · [`src/ens/erc7930.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/ens/erc7930.ts#L81-L192) | `L93-L103` · `L81-L192` | Stores Version-1 ERC-7930 entries concatenated with no separators; the decoder rejects truncation, trailing bytes, non-EVM chains, and wrong address lengths. |
| Resolver isolation | Per-name resolvers (Phase A success / Phase B revert) | [`scripts/ens-deploy.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/scripts/ens-deploy.ts#L598-L878) · [`scripts/ens-verify.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/scripts/ens-verify.ts#L29-L234) | `L598-L878` · `L29-L234` | Phase A proves a key-scoped write succeeds on the shared resolver. Phase B repoints each name to its own resolver and proves AGENT_A’s write on `mfleet-beta.eth` reverts with `EACUnauthorizedAccountRoles`. |

## Claim -> How to verify

| Claim | How to verify |
| --- | --- |
| The raw `/v1/swap` payload has `minHopPriceX36: []` | `FEEDBACK.md` reproduction; `tests/decoder-parity.node.test.ts` decodes the captured payload with both decoders. |
| Our verifier blocks that raw payload fail-closed | `tests/uniswap/verify.test.ts`; live UI **Guardrail** tab → **Raw** → `SLIPPAGE_FIELD_MISSING`. |
| Only one field changes during hardening | `tests/uniswap/harden.test.ts` round-trip invariant; live UI **Guardrail** tab → **One-field diff**. |
| Nine attacks are blocked with expected codes | `data/uniswap-evidence.json` (`patch2b.stageC`); live UI **Guardrail** tab → **Attack console** (`9/9`). |
| Verdicts come from the same code in browser and backend | `src/browser.ts`; `tests/uniswap/*`; live UI **Guardrail** tab → **Verification trace** (policy amountIn `1000000`). |
| The runtime decoder matches official SDK V2_1_2 | `npx vitest run tests/decoder-parity.node.test.ts` → `264 comparisons, 0 mismatches`. |
| Raw calldata was never broadcast | `data/uniswap-evidence.json`; only the hardened tx `0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540` exists. |
| The hardened swap paid the mandate recipient | Hardened tx `0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540`; AGENT_B WETH delta `21200407444435 >= 21094405407212`. |
| Permit2 approvals are correct and separate | `USDC.approve(Permit2)` tx `0x1931d7f1f4880145f0695511724e7e07da1a94cfc18e1a791b4dc8e6587af6d0`; `Permit2.approve(USDC, UR)` tx `0xf3a08da2cad67b012bd21eedb0fa31ac6afde17e1842c8fa7526709f446ee9ae`. |
| ENSIP-28 consent is valid for AGENT_B | `tests/consent.test.ts`; live UI **Fleet** tab; `scripts/ens-verify.ts`. |
| Per-name resolver isolation is real | Phase A success tx `0xb41cdcfe287b07e7a50c69a919696ee29b54f474f58d7974048131c38e5fc141`; Phase B revert tx `0x9f87e2a9f9fcc288eede9eed9fcc02534076c8f2920d3e2547eb4a0fff24b2e2`; live UI **Evidence** tab. |

## Engineering

`192 tests · 264 differential comparisons vs official @uniswap/universal-router-sdk (V2_1_2) · 0 mismatches`

The runtime uses one pure-viem decoder shared by the backend and the browser through [`src/browser.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/src/browser.ts#L1-L50). The official `@uniswap/universal-router-sdk` is enforced only as a CI parity reference in [`tests/decoder-parity.node.test.ts`](https://github.com/vektorG/mandate-fleet/blob/55b1eb27950f9544548ebc0b6424db39360e426b/tests/decoder-parity.node.test.ts#L518-L577); it is never imported by `ui/` and never bundled into browser `dist`. `scripts/scan-ui-build.mjs` rejects the SDK module in the build and fails on any private key, API key, `node:fs`, `node:module`, or `createRequire` reference.

## Reproduce

```bash
npm test
npx vitest run tests/decoder-parity.node.test.ts
npx tsx scripts/ens-verify.ts
npx tsx scripts/ccd-gate-check.ts
npx tsx scripts/ccd-revoke-demo.ts --broadcast
npx tsx scripts/ccd-audit-anchor.ts --broadcast
npx tsx scripts/readiness.ts
npm --prefix ui run build && node scripts/scan-ui-build.mjs
```

`npm test` runs all 206 tests, including the Node-only SDK parity gate and the TASK-02 audit tests. `scripts/ens-verify.ts` re-reads the live Sepolia records and isolation evidence. `scripts/readiness.ts` checks RPC, contract bytecode, ENS records, and balances without signing or broadcasting.

## On-chain evidence

| Item | Sepolia transaction |
| --- | --- |
| AgentRegistry deploy | [`0xb106c842111898b01746d0ad8ff12a537ceac59b2648b7e8fe731ca1f69818c4`](https://sepolia.etherscan.io/tx/0xb106c842111898b01746d0ad8ff12a537ceac59b2648b7e8fe731ca1f69818c4) |
| Register AGENT_A (`agentId 1`) | [`0xff1a87dd8737f39dcf27cff0b725feccb48b8021fef57b4bffd629f4f96202a6`](https://sepolia.etherscan.io/tx/0xff1a87dd8737f39dcf27cff0b725feccb48b8021fef57b4bffd629f4f96202a6) |
| Register AGENT_B (`agentId 2`) | [`0x7576a2cc3c8f182923dacfa28b8a9a4c15a2ff226a18c6cd832a9040579c3b9f`](https://sepolia.etherscan.io/tx/0x7576a2cc3c8f182923dacfa28b8a9a4c15a2ff226a18c6cd832a9040579c3b9f) |
| Register `mfleet-alpha.eth` | [`0x18aad89457246e0fef6e7ef0321bf4ece188ff741384461643b7f2a531dd52d3`](https://sepolia.etherscan.io/tx/0x18aad89457246e0fef6e7ef0321bf4ece188ff741384461643b7f2a531dd52d3) |
| Register `mfleet-beta.eth` | [`0x687b016462de7b165399c33c1ed88973dc10e4457aba02b8dd00b0f2a8ca7af7`](https://sepolia.etherscan.io/tx/0x687b016462de7b165399c33c1ed88973dc10e4457aba02b8dd00b0f2a8ca7af7) |
| Phase A success (shared resolver write) | [`0xb41cdcfe287b07e7a50c69a919696ee29b54f474f58d7974048131c38e5fc141`](https://sepolia.etherscan.io/tx/0xb41cdcfe287b07e7a50c69a919696ee29b54f474f58d7974048131c38e5fc141) |
| Phase B revert (per-name resolver) | [`0x9f87e2a9f9fcc288eede9eed9fcc02534076c8f2920d3e2547eb4a0fff24b2e2`](https://sepolia.etherscan.io/tx/0x9f87e2a9f9fcc288eede9eed9fcc02534076c8f2920d3e2547eb4a0fff24b2e2) |
| `USDC.approve(Permit2)` | [`0x1931d7f1f4880145f0695511724e7e07da1a94cfc18e1a791b4dc8e6587af6d0`](https://sepolia.etherscan.io/tx/0x1931d7f1f4880145f0695511724e7e07da1a94cfc18e1a791b4dc8e6587af6d0) |
| `Permit2.approve(USDC, UR)` | [`0xf3a08da2cad67b012bd21eedb0fa31ac6afde17e1842c8fa7526709f446ee9ae`](https://sepolia.etherscan.io/tx/0xf3a08da2cad67b012bd21eedb0fa31ac6afde17e1842c8fa7526709f446ee9ae) |
| Hardened swap | [`0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540`](https://sepolia.etherscan.io/tx/0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540) |

## Limitations

- **Testnet only.** Sepolia `11155111`; no mainnet funds.
- **Single-hop redundancy.** `minHopPriceX36` is redundant with `amountOutMin` on a 1-hop route; it becomes load-bearing on multi-hop routes.
- **Runtime decoder.** Pure-viem. Official `@uniswap/universal-router-sdk` V2_1_2 is the CI differential parity reference (264 checks, 0 mismatches).
- **Draft ENSIPs.** ENSIP-25/26/28/31 are draft standards; pinned specs with retrieval dates are in `specs/DECISIONS.md`.
- **Public RPC reads.** Browser reads depend on public Sepolia RPCs (multi-provider fallback + explicit `RECORDED — live RPC unavailable` fallback badge).

## AI usage

AI assistance and per-file notes are in [`AI_USAGE.md`](AI_USAGE.md). The full task specifications are in [`specs/`](specs): [`TASK-00.md`](specs/TASK-00.md), [`TASK-01.md`](specs/TASK-01.md), [`TASK-02.md`](specs/TASK-02.md), [`PATCH-2b.md`](specs/PATCH-2b.md), [`TASK-03.md`](specs/TASK-03.md), [`PATCH-3b.md`](specs/PATCH-3b.md), [`TASK-14.md`](specs/TASK-14.md), and [`DECISIONS.md`](specs/DECISIONS.md); design decisions and retrieval dates are in `DECISIONS.md`.

## Roadmap & Team

**Solo builder — kolit_vlom (GitHub: vektorG)**

Shipped: calldata hardening, ENS identity (ENSIP-25 / 26 / 28 / 31), browser/backend decoder parity, and the read-only Sepolia console. Next: a second router family, Permit2 batch flows, and per-agent mandates stored as ENS records with revocation and rotation.
