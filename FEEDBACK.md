# Uniswap Trading API feedback — per-hop slippage bounds

## Per-hop slippage bounds in `/v1/swap` responses

Observed on Ethereum Sepolia (`11155111`), single-hop `USDC -> WETH` V3 route,
fee `100`, `protocols: ["V3"]`, `x-universal-router-version: 2.1.2`,
`slippageTolerance: 0.5`: the returned calldata decodes with
`minHopPriceX36 = []`, which disables the router's per-hop price check
(`V3SwapRouter`: `if (minHopPriceX36.length != 0)`).

For a single-hop route this is redundant with `amountOutMin` and is **not** a
loss-of-funds issue. It matters for multi-hop routes and for integrators relying
on per-hop bounds. The docs also note that older SDKs silently drop this array,
making validation look complete when it is not.

**Request:** document when the API populates `minHopPriceX36`, and consider
populating it for all V3 routes.

### Reproduction (sanitized, 2026-12-04)

Network: Ethereum Sepolia, chain id `11155111`.
Tokens: USDC `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`,
WETH `0xfff9976782d46cc05630d1f6ebab18b2324d6b14`.
Router: `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3` (UR 2.1.2).
Swapper: AGENT_A `0x55e6b3638fF4191dC5824120103Ebe90aA2388f6`.
Recipient: AGENT_B `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f`.

Request headers (API key omitted):

```text
content-type: application/json
accept: application/json
x-universal-router-version: 2.1.2
```

`POST /v1/quote` body:

```json
{
  "tokenIn": "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  "tokenOut": "0xfff9976782d46cc05630d1f6ebab18b2324d6b14",
  "tokenInChainId": 11155111,
  "tokenOutChainId": 11155111,
  "type": "EXACT_INPUT",
  "amount": "1000000",
  "swapper": "0x55e6b3638fF4191dC5824120103Ebe90aA2388f6",
  "recipient": "0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f",
  "slippageTolerance": 0.5,
  "routingPreference": "BEST_PRICE",
  "protocols": ["V3"],
  "permitAmount": "EXACT",
  "urgency": "NORMAL",
  "generatePermitAsTransaction": true
}
```

Quote result:

- `routing: "CLASSIC"`
- route: one V3 hop, fee `100`, pool
  `0xFeEd501c2B21D315F04946F85fC6416B640240b5`
- `output.amount = 21200407444435`
- `output.minimumAmount = 21094405407212`

`POST /v1/swap` body:

```json
{
  "quote": "<the ClassicQuote returned above>",
  "refreshGasPrice": true,
  "simulateTransaction": false,
  "safetyMode": "SAFE"
}
```

Decoded `/v1/swap` calldata (SDK
`CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2)`):

```text
commands:          V3_SWAP_EXACT_IN (0x00) -> SWEEP (0x04)
effective recipient: 0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f
amountIn:          1000000
amountOutMin:      21094405407212
path:              USDC -> WETH, fee 100
minHopPriceX36:    []                 <-- disables the per-hop check
execute deadline:  1796357665
to / value / chain: UR 2.1.2 / 0 / 11155111
```

The raw API payload is blocked by our verifier with
`SLIPPAGE_FIELD_MISSING`, as intended (fail closed).

The finding was confirmed independently with the official SDK decoder: our Node-only
differential suite decodes the real captured response with
`CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2)` and with the
pure-viem runtime decoder. Both return `minHopPriceX36 == []`, and the same suite
compares the two decoders field-for-field over 24 mandatory corpus cases plus 240
deterministic generated payloads (264 comparisons, 0 mismatches).

### Workaround used for the live swap

We rebuilt the **same** command sequence (`V3_SWAP_EXACT_IN -> SWEEP`) and preserved
every field except `minHopPriceX36`. The single-hop floor is exact BigInt:

```text
floor = mandate.minAmountOut * 10^36 / amountIn
      = 21094405407212 * 10^36 / 1000000
      = 21094405407212000000000000000000000000000000
```

Field-level round-trip diff: only `V3_SWAP_EXACT_IN.minHopPriceX36` changed
(`[]` -> `[21094405407212000000000000000000000000000000]`). The hardened payload
passed both our verifier and the on-chain `V3SwapRouter` `eth_call`.

### On-chain evidence

- `eth_call` RAW API payload: **success** (per-hop check disabled).
- `eth_call` HARDENED payload: **success**.
- Hardened swap broadcast:
  `0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540`
  (block `12267139`, success,
  <https://sepolia.etherscan.io/tx/0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540>).
- AGENT_B WETH delta: `21200407444435` (>= `minAmountOut`
  `21094405407212`).
- Permit2 setup txs:
  - `USDC.approve(Permit2, max)`:
    `0x1931d7f1f4880145f0695511724e7e07da1a94cfc18e1a791b4dc8e6587af6d0`
  - `Permit2.approve(USDC, UR, amount, expiration)`:
    `0xf3a08da2cad67b012bd21eedb0fa31ac6afde17e1842c8fa7526709f446ee9ae`
- Pools from `UniswapV3Factory.getPool` (factory
  `0x0227628f3F023bb0B980b67D528571c95c6DaC1c`):
  - fee `100`: `0xFeEd501c2B21D315F04946F85fC6416B640240b5`,
    liquidity `879618228743490`
  - fee `3000`: `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50`,
    liquidity `8797499961305152`

Full request/response, decoded fields, attack verdicts, and tx metadata are in
`data/uniswap-evidence.json` (`patch2b` section).
