# TASK #2 — Uniswap execution + pre-sign calldata verification (Sepolia)

Hours 18-28. TASK #0 and #1 must stay green. Granular commits. No guessed schemas.

## Flow

AGENT_A pays AGENT_B in WETH by swapping USDC -> WETH on Uniswap v3, under an
EIP-712 mandate signed by OWNER. The executable payload comes from the Uniswap
Trading API (Universal Router 2.1.2 calldata). Before anything is signed or
broadcast, the verifier checks that calldata against the mandate. AGENT_B's
address is resolved from ENS (`mfleet-beta.eth`), tying the ENS layer to the
payment.

## Pinned constants (from recon, comment sources)

| Name | Value |
| --- | --- |
| CHAIN_ID | 11155111 |
| UR_2_1_2 | `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3` |
| SWAP_ROUTER02 | `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E` |
| QUOTER_V2 | `0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3` |
| POOL_3000 | `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50` |
| USDC | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` (6 dec) |
| WETH | `0xfff9976782d46cc05630d1f6ebab18b2324d6b14` (18 dec) |
| PERMIT2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| API_BASE | `https://trade-api.gateway.uniswap.org` |
| AGENT_A | `0x55e6b3638fF4191dC5824120103Ebe90aA2388f6` |
| AGENT_B | `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f` (via ENS) |
| OWNER | `0xeB33465E53b824770Ccb428750edfB405776636B` |

## STEP 0 — blocking schema discovery (cap 45 min)

Do not guess request/response fields. Obtain from developers.uniswap.org Trading
API docs AND validate against a live `/v1/quote` response:

- `POST /v1/quote`: required body fields, headers (`x-api-key`,
  `x-universal-router-version: 2.1.2`), `routingPreference`, `protocols:["V3"]`,
  `slippageTolerance` representation (percent, not bps), response shape.
- `POST /v1/swap`: body (quote payload + deadline / gas / safety mode), response
  shape (`swap.data`, `swap.to`, `swap.value`, `swap.chainId`), whether it
  returns Permit2 approval txs.
- Permit2 approval flow: whether the API returns an approval tx, or whether the
  caller sends `USDC.approve(Permit2)` + `Permit2.approve(token, recipient,
  amount, expiration)`.

Record every schema in `specs/DECISIONS.md` with source URL + retrieval date. If a
field is ambiguous, capture a real response and derive it; do not invent. After
45 minutes still unknown: STOP and report exactly what is missing.

## Files

- `src/uniswap/api.ts` — Trading API client, zod schemas from STEP 0, 6 RPS limiter
- `src/uniswap/quoter.ts` — `QuoterV2.quoteExactInputSingle` via `eth_call`
- `src/uniswap/permit2.ts` — approval setup helpers
- `src/uniswap/commands.ts` — UR command allowlist + sentinel resolution + path decode
- `src/uniswap/verify.ts` — extends TASK #0 verifier with live-quote + calldata checks
- `src/uniswap/execute.ts` — `eth_call` simulate -> broadcast -> receipt
- `scripts/uniswap-quote.ts` / `uniswap-execute.ts` / `uniswap-attacks.ts` / `uniswap-fallback.ts`
- `tests/uniswap/*.test.ts`
- `data/uniswap-evidence.json`
- `specs/TASK-02.md` (committed first), update `DECISIONS.md` + `AI_USAGE.md`

## Mandate for this flow

- `owner = OWNER`
- `agent = AGENT_A`
- `tokenIn = USDC`, `tokenOut = WETH`
- `recipient = AGENT_B` (resolved from `mfleet-beta.eth`)
- `allowedRouter = UR_2_1_2`
- `maxAmountIn = 5_000_000` (5 USDC)
- `minAmountOut` derived from QuoterV2 minus 50 bps
- `deadline = now + 1800`
- `nonce` increments per swap

Signed by OWNER.

## Hard rules

- **R1** Headers: `x-universal-router-version: 2.1.2`, `protocols:["V3"]`. NEVER
  UniswapX (unsupported on Sepolia). `routingPreference: BEST_PRICE`.
- **R2** Decode ONLY with
  `CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2)`.
- **R3** `minHopPriceX36`: document exact encoding/semantics from SDK source in
  `DECISIONS.md`. Extract every hop floor; verify it is consistent with
  `mandate.minAmountOut`. Absent/empty -> `SLIPPAGE_FIELD_MISSING` (fail closed).
  Weakened floor -> `SLIPPAGE_FLOOR_TAMPERED`. If semantics cannot be determined,
  fail closed and report — do not approximate.
- **R4** Command allowlist: `V3_SWAP_EXACT_IN` (+ `SWEEP`/`TRANSFER`/`UNWRAP_WETH`
  only if needed and their final recipient == `mandate.recipient`). Unknown
  command -> `UNALLOWED_COMMAND`. Resolve `MSG_SENDER(0x..01)` /
  `ADDRESS_THIS(0x..02)`; compute the EFFECTIVE final recipient and require ==
  `mandate.recipient`. Reject `CONTRACT_BALANCE` amount sentinel unless explicitly
  expected.
- **R5** `swap.to == UR_2_1_2`, `value == 0` (ERC20 input),
  `chainId == 11155111`.
- **R6** V3 path endpoints == `mandate.tokenIn`/`tokenOut`; fee tier in allowlist
  `[3000]`.
- **R7** `execute()` deadline `<= mandate.deadline` and `> now`.
- **R8** `amountIn <= mandate.maxAmountIn`; `amountOutMin >= mandate.minAmountOut`.
- **R9** Divergence: `|apiQuote.amountOut - quoterV2.amountOut| > 50 bps` ->
  `QUOTE_DIVERGENCE`.
- **R10** `eth_call` simulate the swap from AGENT_A BEFORE broadcast. On revert:
  decode, report, do NOT broadcast. Stop on first unexpected revert.
- **R11** Rate limit 6 RPS. Retry only idempotent quote reads (max 2, backoff).
  NEVER retry a broadcast. Never auto-retry `/v1/swap`.
- **R12** `ledger.addSpend(amountIn)` ONLY after a successful on-chain swap.
- **R13** Never log or commit the API key. Sanitize fixtures.
- **R14** Fallback (SwapRouter02 `exactInputSingle`) must ALSO pass verification:
  recipient, tokens, amountIn, amountOutMin, deadline. Use only if API unavailable.
- **R15** Attack scripts NEVER broadcast tampered calldata.

## Stage A — read-only (no broadcast)

- **A1** STEP 0 discovery complete.
- **A2** OWNER transfers 20 USDC to AGENT_A (record tx). Confirm AGENT_A USDC
  balance.
- **A3** Resolve `mfleet-beta.eth` -> AGENT_B; read `accounts[11155111]` +
  consent; assert consent valid and address matches. Use as `mandate.recipient`.
- **A4** Build + sign mandate (OWNER). Persist mandate + signature.
- **A5** `POST /v1/quote` (1 USDC -> WETH, V3, BEST_PRICE). Capture response.
- **A6** QuoterV2 `eth_call` same pair/fee/amount. Capture `amountOut`.
- **A7** Compute divergence; assert `<= 50 bps`.
- **A8** `POST /v1/swap` to obtain UR calldata. Decode; extract commands,
  recipient, `amountIn`, `amountOutMin`, `minHopPriceX36`, path, deadline. Run
  verifier. EXPECT: ok. Save decoded fields + verdict to evidence. NO broadcast.

## Stage B — approvals + execute (gated)

- **B1** Permit2 setup per STEP 0: `USDC.approve(Permit2, max)` from AGENT_A;
  `Permit2.approve(USDC, UR_2_1_2, amount, expiration)`. Record txs. If the API
  returned an approval tx, use it and verify its spender == `UR_2_1_2`.
- **B2** `eth_call` simulate swap from AGENT_A. Only if success, broadcast.
- **B3** Record swap tx hash, block, gas. Confirm AGENT_B WETH balance increased
  by `>= mandate.minAmountOut`. Record pool `slot0`/`liquidity` before/after.
- **B4** `ledger.addSpend(amountIn)`. Persist evidence.

## Stage C — attacks + fallback (no broadcast of tampered data)

- **C1** Take the REAL API calldata from A8 and tamper offline, one at a time:
  weaken a `minHopPriceX36` floor -> `SLIPPAGE_FLOOR_TAMPERED`; remove the
  `minHopPriceX36` array -> `SLIPPAGE_FIELD_MISSING`; change effective recipient
  -> `UNALLOWED_RECIPIENT`; inflate `amountIn` -> `EXCEEDS_MAX_IN`; swap a path
  token -> `UNALLOWED_TOKEN`; push deadline past mandate -> `DEADLINE_PASSED`;
  inject an unknown command -> `UNALLOWED_COMMAND`. For each: verifier BLOCKS with
  the exact code, signing/broadcast spy NEVER called.
- **C2** Divergence attack: inject `apiQuote` differing > 50 bps ->
  `QUOTE_DIVERGENCE`.
- **C3** Fallback: build SwapRouter02 `exactInputSingle` calldata, verify,
  simulate, broadcast a small (1 USDC) swap. Record tx + verification.
- **C4** Save all attack verdicts + fallback tx to evidence.

## Mandatory unit tests (offline, sanitized real fixtures)

- **api**: schema parse of a real `/v1/quote` and `/v1/swap` response; rejects
  missing fields; rate limiter enforces 6 RPS; retry only on quote reads.
- **quoter**: encodes `quoteExactInputSingle` correctly (fixture round-trip).
- **commands**: path decode; `MSG_SENDER`/`ADDRESS_THIS` resolution; effective
  recipient; `CONTRACT_BALANCE` rejection; unknown command ->
  `UNALLOWED_COMMAND`.
- **verify**: each attack code; divergence; happy path ok; `minHopPriceX36`
  absent/weakened.
- **permit2**: approval calldata encoding (token/spender/amount/expiration).
- **fallback**: SwapRouter02 verify pass/fail cases.

Keep ALL TASK #0 + #1 tests green.

## Acceptance

`npm test` all green; `tsc --noEmit` clean.

- Stage A: API quote + QuoterV2 quote + decoded calldata + verifier ok, evidence
  saved.
- Stage B: real swap tx, AGENT_B WETH delta >= `minAmountOut`, ledger updated.
- Stage C: 7 tamper attacks + divergence all blocked with exact codes, no
  broadcast; fallback swap tx recorded.
- `data/uniswap-evidence.json` committed with quotes, decoded fields, verdicts,
  tx hashes, explorer links, pool state, balance deltas. Granular commits.
