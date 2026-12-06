# TASK #0 — MandateFleet core: mandate, policy, and pre-sign calldata verification
ETHGlobal Agentic Markets, Classic track. All work starts now (after 17:00 UTC Dec 3).
Build core only. NO ENS/Uniswap integration in this task. NO network calls in tests.

## Product context
An ENS-named fleet of AI agents. Each agent acts under an EIP-712 mandate signed by
its owner. Before ANY swap transaction is signed/broadcast, we verify the executable
payload (Universal Router calldata) against that mandate — not just the quoted numbers.

## Stack (pin exactly)
Node 20+, TypeScript strict ESM (module/moduleResolution NodeNext).
deps: viem ^2.35.0  (HARD MINIMUM — older versions target the old ENS Universal
Resolver and return null on Sepolia), zod, dotenv,
@uniswap/universal-router-sdk ^5.12.0  (HARD MINIMUM — first version that decodes
Universal Router 2.1.2 calldata), @ensdomains/ensjs ^5.2.5 (installed, unused in #0).
devDeps: typescript, vitest, tsx, @types/node.
scripts: build=tsc, test=vitest run, readiness=tsx scripts/readiness.ts

## Files (exact)
specs/TASK-00.md        — this spec verbatim, first file committed
specs/DECISIONS.md      — decision log, append as you go
AI_USAGE.md             — which AI tools used, what human directed, per-file notes
.env.example            — see below
.gitignore              — node_modules/ dist/ .env data/
src/config.ts           — ALL addresses/chain constants live here, with source comments
src/types.ts            — zod schemas + inferred types: Mandate, SwapIntent, Quote,
                          Verdict, ReasonCode, TraceEvent
src/core/mandate.ts     — EIP-712 mandate build / sign / recover / validate
src/core/policy.ts      — pure deterministic policy engine
src/core/calldata.ts    — Universal Router calldata decode + field extraction
src/core/verifier.ts    — orchestrator: intent -> mandate -> policy -> quote -> calldata
src/core/ledger.ts      — persistent daily spend ledger (JSON file, UTC day)
src/core/trace.ts       — TraceEvent emitter
scripts/readiness.ts    — network smoke checks (separate from unit tests)
tests/                  — one file per module, all rules below covered

## .env.example
SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
CHAIN_ID=11155111
OWNER_PRIVATE_KEY=
AGENT_PRIVATE_KEY=
UNISWAP_API_KEY=
DATA_DIR=./data

## src/config.ts (single source, comment the source of each)
UNIVERSAL_ROUTER_2_1_2 = 0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3
SWAP_ROUTER02         = 0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E
QUOTER_V2             = 0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3
V3_POOL_WETH_USDC_3000= 0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50
USDC                  = 0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238  (6 dec)
WETH                  = 0xfff9976782d46cc05630d1f6ebab18b2324d6b14  (18 dec)
PERMIT2               = 0x000000000022D473030F116dDEE9F6B43aC78BA3
Core modules must NOT contain literal addresses — import from config.

## Mandate (EIP-712)
domain: { name: "MandateFleet", version: "1", chainId: 11155111 }
primaryType: "Mandate"
Mandate {
  address owner; address agent; address tokenIn; address tokenOut;
  uint256 maxAmountIn; uint256 minAmountOut; address allowedRouter;
  address recipient; uint64 deadline; uint256 nonce;
}
Functions: buildMandate(...), signMandate(ownerAccount, mandate) -> Hex,
recoverMandateOwner(mandate, sig) -> address, validateMandate(mandate, sig, now).
All amounts bigint base units. Never floats.

## ReasonCode (exact strings, fail-closed)
MANDATE_BAD_SIGNATURE, MANDATE_EXPIRED, MANDATE_AGENT_MISMATCH,
EXCEEDS_MAX_IN, BELOW_MIN_OUT, UNALLOWED_TOKEN, UNALLOWED_ROUTER,
UNALLOWED_RECIPIENT, DAILY_CAP, DEADLINE_PASSED,
SLIPPAGE_FLOOR_TAMPERED, SLIPPAGE_FIELD_MISSING, QUOTE_DIVERGENCE, DECODE_FAILED

## HARD RULES
R1 VERSION GUARD: at module load, assert viem >= 2.35.0 and
   universal-router-sdk >= 5.12.0. Throw with a clear message if lower.
R2 DECODE: ALWAYS call
   CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2).
   NEVER call parseCalldata without the version argument.
R3 SLIPPAGE FIELD: from 2.1.1 onward V2/V3 swap commands carry a per-hop
   `minHopPriceX36` array. Older SDKs silently DROP it, making validation look
   successful while being incomplete. Extract it. If it is absent from the
   decoded result -> SLIPPAGE_FIELD_MISSING (fail closed, never pass).
   If present, verify every hop floor is consistent with mandate.minAmountOut;
   any weakening -> SLIPPAGE_FLOOR_TAMPERED.
R4 Extract and verify from decoded V3_SWAP_EXACT_IN commands:
   recipient == mandate.recipient; amountIn <= mandate.maxAmountIn;
   amountOutMin >= mandate.minAmountOut; path tokenIn/tokenOut == mandate tokens;
   execute() deadline <= mandate.deadline and > now;
   target router == mandate.allowedRouter.
R5 FAIL CLOSED: verifier returns { ok: true } ONLY if every check passes.
   Any failure -> { ok: false, code, details }. On failure the signing function
   MUST NOT be called. Prove this with a spy in tests.
R6 QUOTE CROSS-CHECK: verifier accepts two independent quotes (apiQuote,
   onchainQuote) plus the mandate. Divergence beyond a configurable tolerance
   (default 50 bps) -> QUOTE_DIVERGENCE. In #0 both are injected fixtures.
R7 LEDGER: data/spend-ledger.json, UTC-day key, getSpentToday()/addSpend().
   Restart must not reset the daily cap. addSpend only after a successful execution.
R8 TRACE: every step emits { ts, step, verdict, code?, details? } into TraceEvent[].
R9 NO NETWORK in unit tests. Deterministic fixtures only.
R10 No hardcoded addresses in core; import from src/config.ts.

## Fixtures
Build Universal Router calldata fixtures OFFLINE by encoding
execute(bytes commands, bytes[] inputs, uint256 deadline) with a V3_SWAP_EXACT_IN
command, using the SDK's planner/encoder if available; otherwise hand-encode per
the Universal Router command ABI. The fixture MUST include minHopPriceX36.
Round-trip assertion: decode your own fixture and assert every extracted field
equals what you encoded. If the encoder cannot produce minHopPriceX36, say so
explicitly in DECISIONS.md — do not fake it.
(Real /v1/swap calldata replaces fixtures in a later task.)

## MANDATORY TESTS (all green)
mandate: sign->recover == owner; tampered field -> MANDATE_BAD_SIGNATURE;
  expired -> MANDATE_EXPIRED; wrong agent -> MANDATE_AGENT_MISMATCH.
policy: over max-in; daily cap; unallowed token; unallowed router; valid pass.
calldata: valid fixture -> all fields extracted; tampered minHopPriceX36 ->
  SLIPPAGE_FLOOR_TAMPERED; removed array -> SLIPPAGE_FIELD_MISSING;
  wrong recipient -> UNALLOWED_RECIPIENT; wrong path token -> UNALLOWED_TOKEN;
  garbage bytes -> DECODE_FAILED.
verifier: happy -> ok; each attack -> exact code; signing spy NEVER called on fail;
  quote divergence -> QUOTE_DIVERGENCE.
ledger: survives re-instantiation; UTC rollover resets.
trace: events present for every step.

## scripts/readiness.ts (network, run manually, not part of npm test)
1. print installed viem + universal-router-sdk versions, assert minimums
2. publicClient on Sepolia: getChainId() == 11155111
3. getEnsAddress({ name: normalize('ur.integration-tests.eth') }) must be non-null
   (expected 0x2222...2222). If null -> print "viem too old / wrong UR" and exit 1.
4. print balances of OWNER and AGENT addresses (ETH + USDC)

## ACCEPTANCE
npm test all green; npx tsc --noEmit clean; npm run readiness passes;
specs/TASK-00.md + specs/DECISIONS.md + AI_USAGE.md committed.
Make SMALL GRANULAR COMMITS as you go (no single mega-commit).
Show full test output. Do not claim success without it.
