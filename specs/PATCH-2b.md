# PATCH #2b — fee-tier revision, calldata hardening, Stage B/C

Status: implemented and executed on Sepolia `11155111` on 2026-12-04.
Supersedes the blocked Stage A decision recorded in `specs/TASK-02.md` and
`specs/DECISIONS.md` (2026-12-03). No earlier restriction is silently weakened:
the raw API payload is still blocked, and only a rebuilt payload that differs in
exactly one field is allowed to execute.

## Context

TASK #2 Stage A found two blockers in the real `/v1/swap` response:

1. The Trading API selected fee tier `100`, while R6 allowed only `[3000]`.
2. The API returned `minHopPriceX36: []`, and Universal Router 2.1.2 treats an
   empty array as “disable the per-hop price check”.

The verifier was correct to fail closed (`SLIPPAGE_FIELD_MISSING`). PATCH #2b
resolves the blockers without relaxing the per-hop protection.

## R6 revision — fee tiers

- `allowedFeeTiers = [100, 3000]`.
- The divergence check uses the fee decoded from the actual route
  (`v3Hops(quote)[0].fee`), never a hard-coded constant.
- Official Sepolia V3 Factory:
  `0x0227628f3F023bb0B980b67D528571c95c6DaC1c`.
- `Factory.getPool(USDC, WETH, fee)` is checked for non-zero liquidity before a
  route is accepted.

Recorded pool state:

| fee | pool | liquidity |
| ---: | --- | ---: |
| `100` | `0xFeEd501c2B21D315F04946F85fC6416B640240b5` | `879618228743490` |
| `3000` | `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50` | `8797499961305152` |

The Stage B route used fee `100`; its pool liquidity is non-zero.

## R3 revision — CATCH, then HARDEN

### Stage 1 — CATCH

The raw `/v1/swap` payload decodes with `minHopPriceX36 = []`. The verifier
blocks it with `SLIPPAGE_FIELD_MISSING`. The raw payload is never signed or
broadcast.

### Stage 2 — HARDEN

`src/uniswap/harden.ts`:

- decodes with
  `CommandParser.parseCalldata(cd, UniversalRouterVersion.V2_1_2)`;
- reuses the outer `commands` bytes unchanged;
- re-encodes only the V3 exact-in input with a non-empty floor array;
- passes non-V3 inputs through byte-identically;
- derives single-hop floors with BigInt only:

  ```text
  floor = mandate.minAmountOut * 10n**36n / amountIn
  ```

- derives multi-hop floors from sequential `QuoterV2` quotes;
- fails closed with `SLIPPAGE_FIELD_MISSING` if any hop cannot be derived;
- returns `BELOW_MIN_OUT` instead of raising `amountOutMin` when the raw
  `amountOutMin` is below the mandate.

### Round-trip one-field invariant

Decode the raw and hardened calldata and compare every field except:

- `minHopPriceX36`,
- the command sequence,
- the `execute` deadline.

Any other difference aborts hardening. The recorded Stage B diff was exactly one
field:

```text
minHopPriceX36: [] -> [21094405407212000000000000000000000000000000]
```

### Slippage check precision

`checkSlippageFloors` uses the exact per-hop ceiling

```text
ceil(in * floor / 1e36)
```

matching the router's integer condition `out * 1e36 / in >= floor`, so the exact
BigInt floor passes without a false `SLIPPAGE_FLOOR_TAMPERED`.

## Stage B execution (2026-12-04)

A fresh quote, mandate, and `/v1/swap` response were used; no Stage A artifact
was reused.

- API `amountOut = 21200407444435`.
- `QuoterV2` fee `100` also returned `21200407444435`.
- Divergence: `0 bps` (tolerance `50 bps`).
- `minAmountOut = 21094405407212`.
- Raw payload: `amountIn = 1000000`, `amountOutMin = 21094405407212`,
  `minHopPriceX36 = []`, execute deadline `1796357665`.
- Raw verifier verdict: `SLIPPAGE_FIELD_MISSING` (blocked, not broadcast).
- Hardened payload: one floor
  `21094405407212000000000000000000000000000000`; verifier verdict `ok`.

### Approvals

Both approval layers are explicit and separate from the swapper:

- `USDC.approve(Permit2, max)`:
  `0x1931d7f1f4880145f0695511724e7e07da1a94cfc18e1a791b4dc8e6587af6d0`
- `Permit2.approve(USDC, UR_2_1_2, amount, expiration)` from the API
  `permitTransaction`; encoded spender verified as Universal Router:
  `0xf3a08da2cad67b012bd21eedb0fa31ac6afde17e1842c8fa7526709f446ee9ae`

### RAW vs HARDENED `eth_call`

| Payload | Verifier | Sepolia `eth_call` | Broadcast |
| --- | --- | --- | --- |
| RAW (`minHopPriceX36: []`) | `SLIPPAGE_FIELD_MISSING` | success | **no** |
| HARDENED (one floor) | `ok` | success | **yes** |

Only the hardened payload was broadcast:

```text
0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540
block 12267139, status success, gas used 281943
```

Postconditions:

- AGENT_B WETH delta `21200407444435 >= minAmountOut 21094405407212`.
- Fee-100 pool liquidity unchanged at `879618228743490`.
- `sqrtPriceX96` moved from
  `364816556690923093173592328499188` to
  `364814647147360341234987940986326`.
- Ledger `2026-12-04`: `0 -> 1000000` (1 USDC).
- SwapRouter02 fallback: verified but `used: false`.

## Stage C — nine offline attacks

Run against the hardened payload. Signing/broadcast calls: `0`.

| # | Attack | Expected and actual block code |
| ---: | --- | --- |
| 1 | weaken a floor | `SLIPPAGE_FLOOR_TAMPERED` |
| 2 | empty the floor array | `SLIPPAGE_FIELD_MISSING` |
| 3 | change the effective recipient | `UNALLOWED_RECIPIENT` |
| 4 | inflate `amountIn` | `EXCEEDS_MAX_IN` |
| 5 | swap a path token | `UNALLOWED_TOKEN` |
| 6 | fee tier outside `[100, 3000]` | `UNALLOWED_FEE_TIER` |
| 7 | deadline past the mandate | `DEADLINE_PASSED` |
| 8 | unknown command | `UNALLOWED_COMMAND` |
| 9 | `apiQuote` diverging by more than 50 bps | `QUOTE_DIVERGENCE` |

All nine were blocked. `data/uniswap-evidence.json` (`patch2b.stageC`) contains
the tampered calldata, expected code, actual code, and diagnostics.

## Feedback artifact

`FEEDBACK.md` records the API observation in non-critical framing:

- On a single-hop route, an empty `minHopPriceX36` is redundant with
  `amountOutMin` and is not a loss-of-funds issue.
- It matters for multi-hop routes and for integrators relying on per-hop bounds.
- The document asks Uniswap to document when the field is populated and to
  populate it for all V3 routes.
- No critical vulnerability is claimed.

## Implementation files

| File | Change |
| --- | --- |
| `src/uniswap/harden.ts` | CATCH/HARDEN rebuild, exact floor, multi-hop quote derivation, field-level round-trip invariant. |
| `src/core/calldata.ts` | Exact per-hop ceiling; fee allowlist widened to `[100, 3000]`. |
| `src/uniswap/{verify,fallback}.ts` | Default fee allowlist and route-derived divergence fee. |
| `src/config.ts` | Sepolia V3 Factory and both WETH/USDC pools. |
| `tests/uniswap/harden.test.ts` | Empty-to-non-empty, exact floor, multi-hop, fail-closed, pass/block, 1-wei rounding. |
| `tests/uniswap/fee.test.ts` | Route fee and `[100, 3000]` allowlist. |
| `scripts/task02-stage-b.ts` | Fresh quote/mandate, approvals, raw/hardened `eth_call`, hardened-only broadcast, balance/pool/ledger assertions. |
| `scripts/task02-stage-c.ts` | Nine offline attacks with exact-code assertions. |
| `FEEDBACK.md` | Non-critical Uniswap API feedback. |
| `data/uniswap-evidence.json` | Raw/hardened calldata, diff, simulations, tx hashes, pools, balances, ledger, attacks. |

## Related commits

- `0899865` — calldata hardening and PATCH #2b fee tiers.
- `f8a3c3e` — Stage B execution and Stage C attacks.
- `ccb6b5f` — Uniswap feedback and PATCH #2b results.
- `488c4ec` — Stage B/C evidence and spend ledger.

## Acceptance

- [x] Fee allowlist is `[100, 3000]`; route fee is read from decoded calldata.
- [x] Factory pool liquidity is checked and recorded.
- [x] Raw API payload is blocked and never broadcast.
- [x] Hardened payload differs in exactly one field.
- [x] RAW and HARDENED `eth_call` both succeed; only HARDENED is broadcast.
- [x] All nine Stage C attacks return their expected block code.
- [x] `FEEDBACK.md` uses the required non-critical framing.
