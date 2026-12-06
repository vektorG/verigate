# PATCH #3b — canonical decoder parity, honest labels, RPC fallback

Status: implemented on 2026-12-04.

This patch makes the decoder-parity claim canonical and machine-checked, replaces
the misleading “SDK Call” tab with honest runtime/reference labelling, and makes
the browser’s Sepolia reads resilient without ever presenting stale data as live.

## One runtime decoder

- The browser and backend use the same pure-viem Universal Router parser in
  `src/uniswap/commands.ts` (`parseUniversalRouterCall`) and the same strict
  decoder in `src/core/calldata.ts` (`decodeCalldata`).
- No SDK code executes in the browser and no browser-only decode fork exists.
- The official `@uniswap/universal-router-sdk` remains the independent oracle,
  but only in Node/CI.

The pure parser also decodes `V3_SWAP_EXACT_OUT`, `V2_SWAP_EXACT_IN`, and
`V2_SWAP_EXACT_OUT` (including the 2.1.1+ `minHopPriceX36` array) so the
differential corpus covers commands the verifier deliberately does not allowlist.
The verifier allowlist is unchanged: only `V3_SWAP_EXACT_IN` plus `SWEEP` /
`TRANSFER` / `UNWRAP_WETH` can pass R4.

## Canonical SDK differential parity gate

`tests/decoder-parity.node.test.ts` imports

```ts
CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2)
```

from `@uniswap/universal-router-sdk` through `createRequire` and compares it
field-for-field against the pure-viem decoder. Any mismatch, or any
success/failure disagreement, fails the suite and CI.

Compared fields:

- command list and order, command type;
- raw recipient and resolved effective recipient (including `MSG_SENDER` /
  `ADDRESS_THIS`);
- `amountIn`, `amountOutMin` (and exact-out `amountOut` / `amountInMax`);
- token path plus every fee tier;
- every `minHopPriceX36` value and array length;
- deadline, `value`, `to`, `chainId`;
- the full decoded parameter map, so no extra field can drift silently.

The Node-only test is never imported by `ui/`, and `scripts/scan-ui-build.mjs`
rejects the SDK package in `ui/dist`.

### Mandatory corpus (24 cases)

1. Real captured raw `/v1/swap` API payload (`minHopPriceX36 == []`).
2. Real captured hardened payload (non-empty floor array).
3. All nine recorded tampered attack payloads.
4. Synthetic V3 multi-hop paths with 2 hops and 3 hops.
5. `V3_SWAP_EXACT_OUT`.
6. `V2_SWAP_EXACT_IN` carrying a 2.1.1 `minHopPriceX36` array, and
   `V2_SWAP_EXACT_OUT`.
7. Sentinel recipients `MSG_SENDER` (`0x…01`) and `ADDRESS_THIS` (`0x…02`).
8. `CONTRACT_BALANCE` amount sentinel.
9. `V3_SWAP_EXACT_IN` followed by `SWEEP` + `TRANSFER` + `UNWRAP_WETH`.
10. Truncated envelope, garbage bytes, truncated V3 input: **both** reject.
11. Unknown command byte: **both** reject.

### Deterministic fuzz

The fuzz generator uses a fixed LCG seed and emits valid V3 exact-in, V3
exact-out, V2 exact-in, V2 exact-out, and settlement-command payloads. Any
success in either decoder where the other throws is a test failure. Assertions
were not weakened to obtain parity.

### Result

```text
parity corpus: 24 cases, 0 mismatches
finding check: SDK minHopPriceX36=[] and runtime minHopPriceX36=[]
parity fuzz:   240 payloads, 0 mismatches
parity total:  264 comparisons, 0 mismatches
```

## Honest UI decoder labelling

The old “SDK Call” inspector tab is replaced by **Decoders**, with separate
panels:

- **Runtime decoder (pure-viem)** — what actually runs in the browser.
- **Reference decoder (@uniswap/universal-router-sdk V2_1_2)** — enforced in CI
  parity; shows recorded reference values that the Node/CI gate proves equal to
  the SDK.

The SDK is never implied to execute in the browser.

## Sepolia RPC fallback pool

Browser sees use:

```text
fallback([publicnode, drpc, 1rpc])
```

with retries and backoff. If every provider fails:

- the UI shows the explicit badge `RECORDED — live RPC unavailable`;
- the recorded snapshot is rendered;
- recorded values are never labelled `LIVE`.

## Evidence dedupe and Fleet `agentId` fix

- Evidence rows are deduplicated by transaction hash, so the AgentRegistry
  entries have a single source and stable React key.
- Fleet `agentId` text no longer breaks mid-token.

## Implementation files

| File | Change |
| --- | --- |
| `tests/decoder-parity.node.test.ts` | 24-case corpus + 240-payload deterministic fuzz parity gate. |
| `src/uniswap/commands.ts` | Extended pure-viem parser for V2/V3 exact-in/exact-out. |
| `src/core/calldata.ts` | Strict runtime decoder used on both sides. |
| `ui/src/components/Inspector.tsx` | “Decoders” panels with honest runtime/reference labels. |
| `ui/src/lib/ens.ts` | Sepolia fallback pool, retries, backoff, recorded badge. |
| `ui/src/components/Evidence.tsx` | Dedupe by transaction hash. |
| `ui/src/components/Fleet.tsx` | Non-breaking `agentId` rendering. |
| `scripts/scan-ui-build.mjs` | Rejects SDK module references in `ui/dist`. |

## Related commits

- `2eb71d6` — canonical SDK differential parity gate.
- `bdcd047` — parity and honest runtime-labelling record.
- `91d004c` — runtime vs CI reference decoder panels.
- `46ee8d0` — RPC fallback, recorded badges, evidence dedupe.
- `4a2d34e` — strict reference-decoder wording.

## Acceptance

- [x] One runtime decoder is shared by browser, backend, and tests.
- [x] The SDK parity gate is part of `npm test` and CI.
- [x] `24 corpus + 240 fuzz = 264 comparisons, 0 mismatches`.
- [x] The browser never bundles or executes the SDK.
- [x] The UI labels runtime and reference decoders honestly.
- [x] Sepolia reads fall back across three providers and badge recorded data.
- [x] Evidence rows are deduplicated and Fleet `agentId` renders intact.
