# Decision Log

Append-only record of design decisions for MandateFleet. Newest entries at the bottom.

## 2026-12-03 — TASK #0 bootstrap

- **Spec first.** `specs/TASK-00.md` is committed verbatim before any source file, per the task.
- **ESM/NodeNext.** `package.json` sets `"type": "module"`; `tsconfig.json` uses
  `module`/`moduleResolution` `NodeNext` with `strict` and `noUncheckedIndexedAccess`.
- **Version guard location.** `src/config.ts` performs the viem /
  `@uniswap/universal-router-sdk` minimum-version assertions at module load (R1), so every
  core module that imports config inherits the guard. Versions are read from the installed
  packages' `package.json` via `createRequire(import.meta.url)`.
- **Amounts.** All monetary values are `bigint` base units. No floats anywhere in policy or
  calldata checks. Basis points are computed with integer bigint math.
- **Fail-closed ordering.** The verifier runs: decode -> mandate signature/expiry/agent ->
  intent policy -> quote cross-check -> calldata semantic checks. The first failure wins and
  no later step can turn a failure into a pass.
- **Ledger.** JSON file under `DATA_DIR` (default `./data`), keyed by UTC calendar day
  (`YYYY-MM-DD`), holding cumulative base-unit spend per day. Writes are atomic
  (temp file + rename). `addSpend` is only called by the caller after a successful
  execution; the verifier does not mutate the ledger.
- **Quotes.** `apiQuote` and `onchainQuote` are injected. Divergence is measured on
  `amountOut` in basis points using integer math; default tolerance 50 bps, configurable
  per verifier call.
- **No network in tests.** Fixtures are encoded offline with viem's ABI encoder; unit tests
  never construct a transport.

## 2026-12-03 — TASK #0 implementation notes

- **Resolved versions.** `viem@2.58.8`, `@uniswap/universal-router-sdk@5.17.0`,
  `@ensdomains/ensjs@5.4.0` (all above the hard minimums). The SDK's `dist/esm` build has
  extensionless relative imports that Node ESM rejects; core code loads the complete CJS
  build through `createRequire` while retaining types via `typeof import(...)`. This is a
  packaging workaround, not a version downgrade.
- **minHopPriceX36 is real, not faked.** The SDK's `RoutePlanner.addCommand(...,
  UniversalRouterVersion.V2_1_2)` encodes the 6-field V3 tuple including the per-hop
  `uint256[]` floors. Fixtures supply floors computed as
  `ceil(minAmountOut * 1e36 / amountIn)` and the round-trip test asserts the decoded value.
  The high-level `SwapRouter` quote path does not compute these floors, so the fixture
  builder passes them explicitly to the planner.
- **Missing-field classification.** With an explicit V2_1_2 parser, a legacy 5-field V3
  payload fails ABI decoding. The decoder still always calls
  `CommandParser.parseCalldata(calldata, V2_1_2)` first; on failure it performs a
  diagnostic decode of the inner legacy tuple. If that succeeds, the result is
  `SLIPPAGE_FIELD_MISSING`, not `DECODE_FAILED`. An empty `minHopPriceX36` array is also
  treated as missing (fail closed).
- **Slippage floor math.** Floors are 1e36-scaled raw `tokenOut/tokenIn` prices. For an
  exact-in swap the product over hops, multiplied by `amountIn`, implies the minimum final
  output; if that is below `mandate.minAmountOut` the verdict is
  `SLIPPAGE_FLOOR_TAMPERED`. A zero floor or a hop-count mismatch is also tampering.
- **Daily cap.** Not part of the mandate struct in TASK-00, so the verifier accepts a
  configurable `dailyCap` and defaults to 10 WETH base units for the WETH->USDC fixture.
  The ledger records `amountIn` and is only written by callers after a successful
  execution; the verifier itself never mutates it.
- **Deadlines.** Mandate expiry is `now >= mandate.deadline`; executable calldata requires
  `now < execute.deadline <= mandate.deadline`. All comparisons are bigint seconds.
- **Test fixture keys.** Deterministic Anvil-style private keys are used in tests only;
  they hold no value and are never used by readiness unless the operator supplies env keys.

## 2026-12-03 — TASK #1 STEP 0 discovery (no on-chain writes)

All items below were retrieved on **2026-12-03**. Nothing in this section is guessed;
typed ABIs come from the pinned deployment artifacts, cross-checked against the docs and
read-only Sepolia `eth_call`/`eth_getCode`. No transaction was sent.

### Sources

- ENSv2 docs: <https://docs.ens.domains/ensv2/permissioned-resolver>,
  <https://docs.ens.domains/ensv2/eth-registrar>, <https://docs.ens.domains/ensv2/verifiable-factory>,
  <https://docs.ens.domains/learn/deployments>
- Pinned deployment artifacts (commit `07e55a056f5b6a9c90119f501bdd05714e67dddd`):
  <https://github.com/ensdomains/contracts-v2/tree/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/deployments/sepolia>
- Solidity source (same commit): `contracts/src/registrar/ETHRegistrar.sol`,
  `contracts/src/resolver/PermissionedResolver.sol`,
  `contracts/src/resolver/libraries/PermissionedResolverLib.sol`,
  `contracts/src/registry/libraries/RegistryRolesLib.sol`
- ENSIPs (all currently **DRAFT**): <https://docs.ens.domains/ensip/25>,
  <https://docs.ens.domains/ensip/26>, <https://docs.ens.domains/ensip/28>,
  <https://docs.ens.domains/ensip/31>
- ERC-7930: <https://eips.ethereum.org/EIPS/eip-7930>

### Canonical Sepolia addresses (all confirmed to have bytecode)

| Contract | Address |
| --- | --- |
| ETHRegistrar | `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3` |
| ETHRegistry (PermissionedRegistry) | `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` |
| UniversalResolverV2 (proxy) | `0x24e1d8e068620b647ca097f961a61055f4f42d72` |
| PermissionedResolver implementation | `0x115eb53f0c60696633855f90b138178fb40b2b2c` |
| MockUSDC (6 decimals) | `0x240b0316df57887dbbe58b586508b19e633a14aa` |
| VerifiableFactory | `0xda70306c98e97ece36f997a21368e53298572991` |
| StandardRentPriceOracle | `0x8196665d4ca7488b6474a9ec8e7d2719fb42263a` |

`ETH_REGISTRY` was also read back from the registrar; `rentPriceOracle` matched
`StandardRentPriceOracle`.

### ETHRegistrar ABI (pinned artifact + source)

```
commit(bytes32)
commitmentAt(bytes32) view returns (uint64)
isAvailable(string) view returns (bool)
makeCommitment(string,address,bytes32,address,address,uint64,bytes32) pure returns (bytes32)
register(string,address,bytes32,address,address,uint64,address,bytes32) returns (uint256)
getRegisterPrice(string,uint64,address) view returns (uint256,uint256)
renew(tuple,address)
ETH_REGISTRY() view returns (address)
rentPriceOracle() view returns (address)
GRACE_PERIOD() view returns (uint64)
MIN_COMMITMENT_AGE() view returns (uint64)
MAX_COMMITMENT_AGE() view returns (uint64)
MIN_REGISTER_DURATION() view returns (uint64)
```

Live Sepolia reads (2026-12-03): `MIN_COMMITMENT_AGE = 60`, `MAX_COMMITMENT_AGE = 86400`,
`MIN_REGISTER_DURATION = 2419200`, `GRACE_PERIOD = 2419200` seconds.
`makeCommitment(label, owner, secret, subregistry, resolver, duration, referrer)` and
`register(label, owner, secret, subregistry, resolver, duration, paymentToken, referrer)`;
duration is `uint64` **seconds**, so TASK #1 uses `31536000` (1 year). `commit` must land
at least 60 s before `register`; the commitment expires after 86 400 s.

Payment is ERC-20 via the `paymentToken` argument. `getRegisterPrice("mfleet-alpha",
31536000, MockUSDC)` and `...("mfleet-beta", ...)` both returned `base = 8000021`,
`premium = 0` base units (USDC has 6 decimals). The oracle reports
`isPaymentToken(MockUSDC) = true` and ratio `1 / 1000000`. The deploy script must
`approve` the registrar for at least `base + premium` before `register`.

### PermissionedResolver setters, roles, and calldata

Setters take the **DNS-encoded name bytes** as their first argument (not a namehash):

```
setAddress(bytes name, uint256 coinType, bytes value)
setText(bytes name, string key, string value)
setData(bytes name, string key, bytes value)
setABI(bytes name, uint256 contentType, bytes data)
setContenthash(bytes name, bytes hash)
setInterface(bytes name, bytes4 interfaceId, address implementer)
setName(bytes name, string name)
multicall(bytes[] data) returns (bytes[])
multicallWithNodeCheck(bytes32 node, bytes[] data) returns (bytes[])
grantSetterRoles(bytes setter, address account) returns (bool)
grantRootRoles(uint256 roleBitmap, address account) returns (bool)
revokeRootRoles(uint256 roleBitmap, address account) returns (bool)
revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)
decodeSetter(bytes setter) pure returns (bytes arg, uint256 resource, uint256 roleBitmap)
getRecordId(bytes32 node) view returns (uint256)
```

`setAddress` with `coinType = 60` sets the ETH address. `setText` sets both plain text
records and the ENSIP record keys (`agent-context`, `accounts[...]`, etc.).

Role bitmaps (from `PermissionedResolverLib.sol`; admin variants are the same bit shifted
left by 128):

```
ROLE_SET_ADDRESS     = 1 << 0
ROLE_SET_TEXT        = 1 << 4
ROLE_SET_CONTENTHASH = 1 << 8
ROLE_SET_ABI         = 1 << 12
ROLE_SET_INTERFACE   = 1 << 16
ROLE_SET_NAME        = 1 << 20
ROLE_SET_DATA        = 1 << 24
ROLE_LINK            = 1 << 28
ROLE_CAN_NAME        = 1 << 120
ROLE_UPGRADE         = 1 << 124
```

`grantSetterRoles(setter, account)` derives the resource from the setter calldata via
`decodeSetter`; e.g. `setText(name, "agent-context", ...)` is authorized by
`ROLE_SET_TEXT` on `keccak256(bytes("agent-context"))` (or on the root resource).
`grantRootRoles` applies a bitmap at the root, which is what the isolation proof's Phase A
uses. The relevant registry role for `setResolver` is `ROLE_SET_RESOLVER = 1 << 24`.

### Registry, factory, resolver

```
ETHRegistry.register(string,address,address,address,uint256,uint64) returns (uint256)
ETHRegistry.setResolver(uint256 anyId, address)             // ROLE_SET_RESOLVER
ETHRegistry.getResolver(string) view returns (address)
ETHRegistry.setSubregistry(uint256 anyId, address)
VerifiableFactory.deployProxy(address,uint256,bytes) returns (address)
UniversalResolverV2.resolve(bytes,bytes) view returns (bytes,address)
UniversalResolverV2.findResolver(bytes) view returns (address,bytes32,uint256)
UniversalResolverV2.reverse(bytes,uint256) view returns (string,address,address)
```

### Record-key formats (verbatim from the ENSIPs)

- **ENSIP-25** `agent-registration[<registry>][<agentId>]`; `<registry>` is a full
  ERC-7930 Interoperable Address with a 20-byte EVM address. Example from the ENSIP:
  `agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]`.
- **ENSIP-26** `agent-context`, `agent-endpoint[<protocol>]` with documented protocols
  `mcp`, `a2a`, `web`.
- **ENSIP-28** `accounts[<chain-id>]` (decimal chain id) and
  `accounts[<chain-id>][<account>]` (account is `0x` + lowercase hex). The listing value is
  `abi.encode(address ...)`; each account proof value is
  `abi.encode(uint256 expiresAt, bytes signature)`. `expiresAt` must be non-zero, in the
  future at verification, and at most two years ahead.
- **ENSIP-28 consent** EIP-712 domain
  `{ name: "ENS Name Owned Accounts", version: "1", chainId: <record chain> }` (no
  `verifyingContract`), struct
  `Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)` where
  `node = namehash(name)`. Type hash
  `0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d`; Sepolia domain
  separator `0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6`.
  Both are asserted in `tests/consent.test.ts`.
- **ENSIP-31** `payment-preference`; value is Version-1 ERC-7930 entries **directly
  concatenated with no separators**, order is preference order. Native assets use a
  zero-length address (Chain Identifier).

### ERC-7930 binary format

`version(2 bytes) | chainType(2 bytes) | chainReferenceLength(1) | chainReference |
addressLength(1) | address`. Version 1, EVM chain type `0x0000`, chain reference is the
minimal big-endian CAIP-350 chain id (Sepolia `0xaa36a7`, mainnet `0x01`). Required
vectors are byte-exact in `tests/erc7930.test.ts`:

```
USDC mainnet   0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48
Native mainnet 0x00010000010100
Sepolia USDC   0x0001000003aa36a7141c7d4b196cb0c7b01d743fbc6116a902379c7238
Sepolia WETH   0x0001000003aa36a714fff9976782d46cc05630d1f6ebab18b2324d6b14
```

### Implementation decisions for the pure modules

- `src/ens/dns.ts` uses viem's `normalize`, `namehash`, `labelhash`, and `packetToBytes`.
  Resolver setters use DNS bytes; only ENSIP-28 consent uses `namehash`.
- `src/ens/erc7930.ts` encodes/decodes single and concatenated entries; decoding rejects
  truncated input, trailing bytes, non-EVM chain types, wrong EVM address lengths, and an
  empty chain-reference+address pair.
- `src/ens/keys.ts` validates that an ENSIP-25 registry is a full address (not a chain
  identifier) and normalises chain ids to base-10 without leading zeros.
- `src/ens/consent.ts` builds/signs/recovers the ENSIP-28 message; signing is done with the
  consenting account's key, not the name owner's.
- `src/ens/addresses.ts` pins every address above and `ONE_YEAR_SECONDS = 31536000n`.
- All new tests are offline; network access stays in scripts only.

## 2026-12-03 — TASK #1 PATCH #1b STAGE A pre-flight (read-only, zero transactions)

Nothing in this stage broadcast a transaction. All results are from ABI JSON, pinned
source, `eth_call`, `eth_getCode`, and `eth_getBalance` on Sepolia.

### A1 — exact parameter names (from pinned ABI JSON)

Source: `contracts/deployments/sepolia/{ETHRegistrar,VerifiableFactory}.json` at commit
`07e55a056f5b6a9c90119f501bdd05714e67dddd` (retrieved 2026-12-03).

```
makeCommitment(label, owner, secret, subregistry, resolver, duration, referrer)
  [0] label       string
  [1] owner       address
  [2] secret      bytes32
  [3] subregistry address (IRegistry)
  [4] resolver    address
  [5] duration    uint64  (seconds)
  [6] referrer    bytes32

register(label, owner, secret, subregistry, resolver, duration, paymentToken, referrer)
  [0] label        string
  [1] owner        address
  [2] secret       bytes32
  [3] subregistry  address (IRegistry)
  [4] resolver     address
  [5] duration     uint64  (seconds)
  [6] paymentToken address (IERC20)   <-- ERC-20 payment token
  [7] referrer     bytes32

getRegisterPrice(label, duration, paymentToken)
  [0] label        string
  [1] duration     uint64
  [2] paymentToken address (IERC20)

deployProxy(implementation, salt, data)
  [0] implementation address
  [1] salt           uint256   <-- CREATE2 user salt, NOT msg.value
  [2] data           bytes     <-- initializer calldata
```

- **`register` takes the LABEL, not the full name.** For `mfleet-alpha.eth` the
  argument is `"mfleet-alpha"`; the contract appends `.eth` implicitly. The same is true
  of `makeCommitment` and `getRegisterPrice`.
- **`paymentToken` is input index 6 of `register`** and input index 2 of
  `getRegisterPrice`.
- **`deployProxy`'s `uint256` is `salt`.** The factory computes
  `keccak256(abi.encode(msg.sender, salt))` as the outer CREATE2 salt, so the same user
  salt from different callers cannot collide. It is not a payable value.

### A2 — factory fee / token / approval

Source: `ensdomains/verifiable-factory` at commit
`c1090aec465ab30d494c96bd7d2a147b4f0b0173` (the submodule pin inside contracts-v2),
`src/VerifiableFactory.sol`, retrieved 2026-12-03.

- **No fee.** `deployProxy` is `nonpayable`, contains no `msg.value`, no fee constant, no
  price-oracle call, and no ERC-20 transfer. Its ABI exposes only `deployProxy`,
  `predictProxyAddress`, `proxyLogic`, and `verifyContract`.
- **No token and no `approve`.** The factory does not quote `StandardRentPriceOracle`
  (`0x8196…263a`); that oracle belongs to `ETHRegistrar`, not the factory.
- Read-only Sepolia reads: `proxyLogic() = 0xC41576B4B809B99CF0fF2e5B41b4F147cd9b6BDd`;
  `predictProxyAddress(OWNER, 0) = 0xC2BC597F11770e3b6ceD4680bebeF56bB413BFEc`.
- **Stage B/C implication:** only `MockUSDC.approve(ETHRegistrar, amount)` is needed.
  No second approval for the factory.

### A3 — `getRegisterPrice` quote reproduced

Exact call used (read-only):

```
getRegisterPrice(
  label        = "mfleet-alpha",
  duration     = 31536000,
  paymentToken = 0x240b0316df57887dbbe58b586508b19e633a14aa (MockUSDC)
)
=> base    = 8000021
   premium = 0
   total   = 8000021   (6-decimal USDC base units)
```

This matches the earlier quote. `mfleet-beta` produced the same base/premium in the
STEP 0 read.

### A4 — setter calldata + `decodeSetter` assertion

Built with the documented empty DNS name (`0x00`):

```
setText(name = 0x00, key = "agent-endpoint[web]", value = "")
decodeSetter(setTextCalldata) on PermissionedResolverImpl 0x115e…2b2c
=> arg        = 0x6167656e742d656e64706f696e745b7765625d  ("agent-endpoint[web]")
   resource   = 6654793338975874073312747529972591099847889057846901160559539720112987304856
   roleBitmap = 16  (ROLE_SET_TEXT = 1<<4)
```

The resource equals `keccak256(bytes("agent-endpoint[web]"))` exactly. All three
assertions passed: `arg == "agent-endpoint[web]"`, resource matches the keccak, and
`roleBitmap == 1<<4`. `grantSetterRoles` can therefore be given this setter calldata
directly.

### A5 — agent funding (read-only balances)

| Role | Address | Balance |
| --- | --- | --- |
| OWNER | `0xeB33465E53b824770Ccb428750edfB405776636B` | 0.3293861998784676 ETH |
| AGENT_A | `0x55e6b3638fF4191dC5824120103Ebe90aA2388f6` | 0.05 ETH |
| AGENT_B | `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f` | 0.02 ETH |

AGENT_B exists, is an EOA (no bytecode), and holds exactly `0.02 ETH`, which satisfies
`>= 0.02 ETH`. **A5 passes.** Stage A is clear to proceed to Stage B after review.

## 2026-12-03 — TASK #1 G1/G2 pre-execution gates

### G1 — `subregistry` and `referrer`

Verified from the official ENSv2 registration script at
<https://github.com/ensdomains/contracts-v2/blob/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/script/testNames/registrar.ts>
(retrieved 2026-12-03), which calls:

```
makeCommitment(label, owner, secret, zeroAddress, resolver, duration, zeroReferrer)
register(label, owner, secret, zeroAddress, resolver, duration, paymentToken, zeroReferrer)
```

- `subregistry = 0x0000000000000000000000000000000000000000`. We are not issuing
  subnames, so the name has no subregistry. Passing `ETHRegistry` is not required; the
  official script uses the zero address.
- `referrer = 0x0000…0000` (32 zero bytes). No referral is being paid.

Both values are fixed for every `makeCommitment`/`register` call in TASK #1.

### G2 — resolver before commit

The Phase A shared resolver will be deployed first and its address passed into
`makeCommitment` and `register`. If `eth_call` simulation of `register` with that
non-zero resolver reverts, the fallback is `resolver = 0x0` followed by an ETHRegistry
`setResolver` repoint after registration. The commitment stores the resolver address,
so the fallback path would require a fresh commitment/commit (the existing commitment
is bound to the original resolver and cannot be reused).

## 2026-12-03 — TASK #1 Stage B/C/D execution results

All on-chain steps below were broadcast to Sepolia (chain id 11155111) in the
order B0 → B1 → C1 → B2/B3 → C4–C6 → D0–D6. Every transaction hash and explorer
link is in `data/ens-evidence.json` and `deployments/11155111.json`.

### G1 — confirmed values

- `subregistry = 0x0000000000000000000000000000000000000000`
- `referrer = 0x0000000000000000000000000000000000000000000000000000000000000000`

Source (retrieved 2026-12-03): ENS `contracts-v2` test-name registrar script,
<https://github.com/ensdomains/contracts-v2/blob/07e55a056f5b6a9c90119f501bdd05714e67dddd/contracts/script/testNames/registrar.ts>.
Both values were passed unchanged to `makeCommitment` and `register`.

### G2 — resolver supplied before commit

The Phase A shared resolver was deployed first and passed into both
`makeCommitment` and `register`. The `register` `eth_call` simulations passed with
this non-zero resolver, so the `resolver = 0x0` fallback was **not** used. After
registration the names were repointed to their final per-name resolvers for
Phase B (the shipped configuration).

### Stage B0 — AgentRegistry

- Compiled with `solc` 0.8.26, `evmVersion: "paris"`, optimizer 200 runs.
- `AgentRegistry` deployed at
  `0x447610b911ab245ff55b91b79c84a4c9dc5dab82`
  (`0xb106c842111898b01746d0ad8ff12a537ceac59b2648b7e8fe731ca1f69818c4`).
- AGENT_A registered as `agentId = 1`
  (`0xff1a87dd8737f39dcf27cff0b725feccb48b8021fef57b4bffd629f4f96202a6`).
- AGENT_B registered as `agentId = 2`
  (`0x7576a2cc3c8f182923dacfa28b8a9a4c15a2ff226a18c6cd832a9040579c3b9f`).
- `cardURI = https://github.com/vektorG/mandate-fleet` (the real repository URL).
- Read-back confirmed `ownerOf == OWNER` and `agentOf ==` the corresponding agent.

### Stage B1 — MockUSDC funding and approval

- `getRegisterPrice` returned `8_000_021` per name, total `16_000_042` (6 decimals).
- `mint(OWNER, 100_000_000)` tx `0xb9046a21554dc6bca4f5277fc26aebd09eae23d22df637061fae770b0130d7a4`.
- `approve(ETHRegistrar, 16_000_042)` tx
  `0x598385bad721ca0157ec7690c8bef7bf76c0fc73a1a802713d9d3186362f848b`.
- No native value was sent with registration.

### Stage C1 — shared resolver + G4

- Shared `PermissionedResolver` proxy deployed at
  `0x78b3A52D1256b47141320a2705490D2C32338Def`
  (`0xd177fe633bbd300101926939b2a2037e913b8c4749d0b1d4d99a0fc432ab1b21`).
- Initialized with `OWNER` granted `ROLES.ALL`; factory root bitmap is `0`.
- G4 read-back: `ROLE_SET_ADDRESS = true`, `ROLE_SET_TEXT = true`,
  `ROLE_SET_DATA = true`; OWNER root bitmap
  `0x1111…1111`, factory root bitmap `0`.

### Stage B2/B3 — commit → wait → register

- Commitments persisted verbatim in `data/ens-commitments.json` and reused for the
  reveal (no parameter changes).
  - `mfleet-alpha`: `0x9940e343baa2d59564cb231ec181c60caeb0bd5ff9e5dd9f377fcb916205b89c`
    (commit tx `0x630922528ed4dccd402de35eac96f6bd7799092a1a2550ed1796c76d27979ee0`)
  - `mfleet-beta`: `0x25deb7f5bd4a00f6be72a9e7dc197ff80642472cd4d825c83c76096ebcdbe8de`
    (commit tx `0x6ddf2ab66af7e5d5ecf516e83db197b0dfff5e9eeca0e952932ed76fe8675ffd`)
- Waited past `MIN_COMMITMENT_AGE` (≥ 65 s) before each reveal; price was queried
  again immediately before each `register`.
- `mfleet-alpha` registered in
  `0x18aad89457246e0fef6e7ef0321bf4ece188ff741384461643b7f2a531dd52d3`.
- `mfleet-beta` registered in
  `0x687b016462de7b165399c33c1ed88973dc10e4457aba02b8dd00b0f2a8ca7af7`.
- `ETHRegistry.getOwner(labelhash)` returned OWNER and `getResolver(label)` returned
  the resolver supplied at registration for both names.

### Stage C4–C6 — Phase A (shared resolver)

- Records written to the shared resolver for both names.
- `decodeSetter(setText(0x00, "agent-endpoint[web]", ""))` returned
  `arg = "agent-endpoint[web]"`, `resource = keccak256(bytes(key))`,
  `roleBitmap = 16`.
- `grantSetterRoles(setter, AGENT_A)` tx
  `0x3e3f094d0c01dfeed756eaa00a90929b1808da141d8ad0bb1b5e5a003d111d01`;
  `hasRoles(resource, ROLE_SET_TEXT, AGENT_A) == true` and AGENT_A has no root role.
- AGENT_A then wrote `agent-endpoint[web] = "phase-a-shared-resolver-write"` on
  `mfleet-beta.eth`: tx
  `0xb41cdcfe287b07e7a50c69a919696ee29b54f474f58d7974048131c38e5fc141`
  (**success**, as expected). The value is still readable on the shared resolver and
  is asserted by `scripts/ens-verify.ts`.

### Stage D0–D6 — Phase B (per-name resolvers)

- Two fresh resolver proxies deployed and initialized with the same OWNER-only
  `ROLES.ALL` grant:
  - `resolver_A = 0xE6F50565F6631e4F1D11a4aB788e97F6187BC17e`
    (`0xff6abd2bc972cd9be9d72ba1298bc4c741a1f4c3c0dbf311e00e0cde52185e50`)
  - `resolver_B = 0xAE3b6A35F35CEBB1A12932d416bE5DEe12767Ad0`
    (`0xbbf09b956d795cfee40ef547075e3277e0f8099ff66d048565fdee4874fb84fc`)
- G4 on both: address/text/data roles `true` for OWNER, factory root bitmap `0`.
- D0 simulations of `setResolver` passed before broadcast.
- Repointed `mfleet-alpha` → `resolver_A`
  (`0xaa244fe4cb3e32d7f3516bc16919cd336ec33667dbca532c03fd98015860f89d`)
  and `mfleet-beta` → `resolver_B`
  (`0x7a8fa50715a5cdf367279cbf9fbafcb27a75b774830acbcf0bf89e431bb17f32`);
  `getResolver` read back both values.
- Owner wrote the full record set to each per-name resolver.
- `grantSetterRoles(setter, AGENT_A)` on `resolver_A` only: tx
  `0xff637d921a4a8f97534505a08405f59a6dc6e1fc049f30c92c45bd9dea8ae40e`.
  Confirmed `hasRoles` true on A, false on B, and no root role.
- AGENT_A attempted the same BETA write on `resolver_B`:
  - `eth_call` revert decoded as
    `EACUnauthorizedAccountRoles(6654793338975874073312747529972591099847889057846901160559539720112987304856, 16, 0x55e6b3638fF4191dC5824120103Ebe90aA2388f6)`
    with revert data
    `0x4b27a133…a2388f6`.
  - Real broadcast with manual `gasLimit = 300000` mined as **reverted**:
    `0x9f87e2a9f9fcc288eede9eed9fcc02534076c8f2920d3e2547eb4a0fff24b2e2`.
  - `mfleet-beta.eth` still resolves `agent-endpoint[web]` to the OWNER-written
    `https://github.com/vektorG/mandate-fleet`.

### Notes

- The spec's suggested `src/ens/*` split and `scripts/ens-isolation.ts` were folded
  into `scripts/ens-common.ts` / `scripts/ens-deploy.ts` stages so every network
  action stays behind an explicit, resumable stage command. The pure modules and
  their unit tests remain in `src/ens/` as required.
- `data/` is gitignored; `data/ens-evidence.json` is force-added so the required
  acceptance artifact is committed.

## 2026-12-03 — TASK #2 STEP 0: Uniswap Trading API schemas + `minHopPriceX36`

### Sources (retrieved 2026-12-03)

- OpenAPI document: <https://trade-api.gateway.uniswap.org/v1/api.json>.
- Swapping API integration guide:
  <https://developers.uniswap.org/docs/trading/swapping-api/start-building/integration-guide>.
- Permit2 guide:
  <https://developers.uniswap.org/docs/trading/swapping-api/concepts/permit2>.
- `create_swap_transaction` reference:
  <https://developers.uniswap.org/docs/api-reference/create_swap_transaction>.
- Universal Router source, commit `3be05ae044039af7610414da0ac36e4944eea566`
  (2026-11-09):
  - `contracts/modules/uniswap/v3/V3SwapRouter.sol`
  - `contracts/libraries/Constants.sol`
  - `contracts/base/Dispatcher.sol`
  - `contracts/libraries/Commands.sol`
  - <https://github.com/Uniswap/universal-router/tree/3be05ae044039af7610414da0ac36e4944eea566>
- Installed SDK: `@uniswap/universal-router-sdk@5.17.0` (source under
  `node_modules/@uniswap/universal-router-sdk/src/`).

### `POST /v1/quote`

Headers (all required except where noted):

```text
x-api-key: <secret>
content-type: application/json
accept: application/json
x-universal-router-version: 2.1.2
```

Required body fields (from `QuoteRequest` in the OpenAPI document): `type`
(`EXACT_INPUT`), `amount` (base units, decimal string), `tokenInChainId`,
`tokenOutChainId`, `tokenIn`, `tokenOut`, `swapper`. Exactly one of
`slippageTolerance` (a **percent**, `0..100`, at most two decimals, not bps) or
`autoSlippage: "DEFAULT"` is required. Optional: `recipient`, `routingPreference`
(`BEST_PRICE` or `FASTEST`; with `protocols` set, only `BEST_PRICE` is allowed),
`protocols` (for TASK #2 exactly `["V3"]`), `permitAmount` (`FULL` or `EXACT`),
`urgency` (`NORMAL` / `FAST` / `URGENT`), `generatePermitAsTransaction`,
`includeRouteCandidates`.

Response (`QuoteResponse`): `requestId`, `routing`, `quote` (a `ClassicQuote`),
`permitData` (nullable), `permitTransaction` (nullable), `swapTransaction`
(optional), `isTokenApprovalApplicable`, `permitGasFee`, `swapGasFee`,
`sponsorshipInfo` (internal). Live `ClassicQuote` fields used by TASK #2:
`chainId`, `swapper`, `tradeType`, `route` (array of arrays of pool hops),
`input { amount, token, maximumAmount }`, `output { amount, token, recipient,
minimumAmount }`, `slippage`, `quoteId`, `routeString`, `priceImpact`,
`gasFee`, `gasUseEstimate`, `blockNumber`, `txFailureReasons`,
`aggregatedOutputs`. A V3 hop is `{ type: "v3-pool", address, tokenIn:
{address,chainId,symbol,decimals}, tokenOut: {...}, sqrtRatioX96, liquidity,
tickCurrent, fee, amountIn, amountOut }`. `fee` is a decimal string in
hundredths of a bip (`"100"` = 0.01%, `"3000"` = 0.30%).

Live validation (2026-12-03, 1 USDC -> WETH): `requestId`
`e481c039e3f67129b85584c76b1b711e`, `routing: "CLASSIC"`, route
`[v3 0xFeEd501c2B21D315F04946F85fC6416B640240b5 fee 100]`,
`output.amount = 21154552421322`, `output.minimumAmount = 21048779659215`.

### `POST /v1/swap`

Headers are the same as `/v1/quote`. Required body field: `quote` (the
`ClassicQuote` returned by `/v1/quote`). Optional: `signature` + `permitData`
(only when `/v1/quote` returned non-null `permitData`), `refreshGasPrice`,
`simulateTransaction`, `safetyMode: "SAFE"`, `deadline` (UNIX seconds),
`urgency`. `signature` and `permitData` are both omitted when the quote returned
no Permit2 message. The API does not accept a `recipient` override in
`/v1/swap`; the recipient is fixed in the quote.

Response (`CreateSwapResponse`): `requestId`, `swap` and optional `gasFee`.
`swap` is `{ to, from?, data, value, chainId, gasLimit?, maxFeePerGas?,
maxPriorityFeePerGas?, gasPrice? }`. `value` is a quantity string: the live UR
response uses `"0x00"` while the schema docs say `"0"`; the client accepts both
and normalizes to `bigint`. `data` is the Universal Router 2.1.2 `execute(...)`
calldata. `/v1/swap` does **not** return a separate Permit2 approval
transaction; approvals are the caller's responsibility (see below).

Live validation (2026-12-03, 1 USDC -> WETH): `swap.to =
0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3`, `swap.value = "0x00"`,
`swap.chainId = 11155111`, decoded commands `V3_SWAP_EXACT_IN` then `SWEEP`,
effective recipient `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f`.

### Permit2 flow

`isTokenApprovalApplicable: true` means the input token is pulled through an
allowance. There are two equivalent API modes:

1. **Permit message mode** (`generatePermitAsTransaction` omitted or false):
   `/v1/quote` returns `permitData` with domain
   `{ name: "Permit2", chainId: 11155111, verifyingContract:
   0x000000000022D473030F116dDEE9F6B43aC78BA3 }`, types
   `PermitSingle(details,spender,sigDeadline)` / `PermitDetails(token,amount,
   expiration,nonce)`, and values `{ details: { token, amount, expiration,
   nonce }, spender: <Universal Router>, sigDeadline }`. The swapper signs the
   EIP-712 `PermitSingle`; the signature and `permitData` are sent back in the
   `/v1/swap` body, and the Universal Router embeds a `PERMIT2_PERMIT` command
   in its calldata.
2. **Permit transaction mode** (`generatePermitAsTransaction: true`, used in
   Stage A): `/v1/quote` returns `permitData: null` and a `permitTransaction`
   `{ to: PERMIT2, from: swapper, data: 0x87517c45..., value: "0x00", chainId }`.
   `0x87517c45` is `Permit2.approve(address token, address spender, uint160
   amount, uint48 expiration)`. The live `permitTransaction` encoded
   `token = USDC`, `spender = 0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3`
   (`UR_2_1_2`), `amount = 0x0f4240` (1 USDC), and a uint48 expiration.

In **both** modes the ERC-20 allowance to Permit2 is a separate transaction from
the swapper: `USDC.approve(PERMIT2, amount)`. Stage B must therefore send:

```text
1. USDC.approve(PERMIT2, amount)                       // ERC-20 layer
2. Permit2.approve(USDC, UR_2_1_2, amount, expiration) // Permit2 layer
```

If `permitTransaction` is used, verify its `to == PERMIT2`, selector
`0x87517c45`, and encoded `spender == UR_2_1_2` before sending it. If
`permitData` is used, verify `permitData.values.spender == UR_2_1_2` and sign
the exact typed data. The API never returns the ERC-20 approval transaction.

### `minHopPriceX36` exact encoding and semantics

Authoritative implementation: Universal Router `V3SwapRouter.sol` (v2.1.2
source above) and `Constants.sol`:

```solidity
uint256 internal constant PRICE_PRECISION = 1e36; // Constants.sol
```

**Exact-input** (`v3SwapExactInput`), per hop:

```solidity
uint256 price = amountIn * Constants.PRICE_PRECISION / previousAmountIn;
uint256 minPrice = minHopPriceX36[hopIndex];
if (price < minPrice) revert V3TooLittleReceivedPerHop(hopIndex, minPrice, price);
```

`previousAmountIn` is the input to the current hop; `amountIn` is the current
hop's output and the next hop's input. Therefore each entry is a **raw-unit
(wei-like) price floor** `tokenOut_raw / tokenIn_raw`, scaled by `1e36`:

```text
floor_i <= (out_i * 1e36) / in_i
```

It is **not** decimal-normalized. The array length must equal the number of V3
hops: for a packed V3 path `path.length == minHopPriceX36.length * 23 + 20`,
otherwise the router reverts `V3HopPriceAndPathLengthMismatch`. An **empty
array disables the per-hop check** (`if (minHopPriceX36.length != 0)`), so an
empty array is not a floor.

For exact-input the floors telescope to a lower bound on final output:

```text
out_n >= amountIn * Π floor_i / (1e36)^n
```

which is exactly what `src/core/calldata.ts::checkSlippageFloors` computes. A
weakened floor at any hop can only lower this bound, so the product check is a
valid R3 check. For exact-output the same per-hop ratio is checked, but hops
execute in reverse and `hopIndex` starts at `length - 1`; the verifier only
permits `V3_SWAP_EXACT_IN`, so exact-output is out of scope.

SDK side: `@uniswap/universal-router-sdk@5.17.0` defines the V2.1.1+ V3
exact-in ABI in `src/utils/routerCommands.ts` as
`(address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool
payerIsUser, uint256[] minHopPriceX36)`, and
`src/utils/commandParser.ts` decodes it only when
`CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2)` is used.
The README describes the value as "a 1e36-scaled price floor". The high-level
`SwapRouter` quote path does not compute floors; they are only encoded when the
caller supplies them.

**Live API finding (2026-12-03):** every `/v1/swap` response tested for the
1 USDC -> WETH single-hop Sepolia route returned `minHopPriceX36: []`. The
contract treats an empty array as "disable per-hop checks", so R3 fails closed
with `SLIPPAGE_FIELD_MISSING`. The API also selected the 0.01% pool
(`fee = 100`, `0xFeEd501c2B21D315F04946F85fC6416B640240b5`), not the pinned
0.30% pool (`fee = 3000`, `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50`).

### Stage A execution (2026-12-03)

- **A2 funding:** OWNER -> AGENT_A, 20 USDC (20,000,000 base units), tx
  `0x14c7649e5c595c4e71e0c9f77ac11613f6bcefb43eb6b3deb08f890a73a94fe9`
  (block 12264781, success,
  <https://sepolia.etherscan.io/tx/0x14c7649e5c595c4e71e0c9f77ac11613f6bcefb43eb6b3deb08f890a73a94fe9>).
  AGENT_A: 20 USDC, 0.049999999662085788 ETH (>= 0.04).
- **A3 ENS:** `mfleet-beta.eth` -> `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f`
  via resolver `0xAE3b6A35F35CEBB1A12932d416bE5DEe12767Ad0`;
  `accounts[11155111]` decodes to AGENT_B; the ENSIP-28 proof at
  `accounts[11155111][0x27f1...a32f]` decodes to `(expiresAt =
  1827858612, signature)` and recovers AGENT_B. Consent valid.
- **A5 quote:** 1 USDC -> WETH, V3, `BEST_PRICE`, 0.5% slippage.
  API `amountOut = 21153650234547`; route fee 100.
- **A6 QuoterV2:** fee 100 -> `21153650234547`; fee 3000 ->
  `21133407737542` (both raw WETH units).
- **A7 divergence:** 0 bps (tolerance 50 bps).
- **A4 mandate:** owner OWNER, agent AGENT_A, USDC -> WETH,
  `maxAmountIn = 5000000`, `minAmountOut = 21047881983374`
  (`floor(quoterOut * 9950 / 10000)`), `allowedRouter = UR_2_1_2`,
  `recipient = AGENT_B`, `deadline = now + 1800 + 300` (the API builds its own
  ~30-minute deadline at swap-build time a few seconds after signing; the
  300-second headroom keeps R7 satisfied), `nonce = now`. Signed by OWNER and
  persisted to `data/task02-mandate.json`.
- **A8 `/v1/swap` decode (real API calldata):**
  - commands: `V3_SWAP_EXACT_IN` (type 0) -> `SWEEP` (type 4)
  - effective recipient: `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f`
    (AGENT_B; both the V3 swap and the SWEEP pay it)
  - `amountIn = 1000000`
  - `amountOutMin = 21047881983374`
  - path: `USDC -> WETH`, fee `100`
  - `minHopPriceX36 = []`
  - `execute` deadline `1796326421`
  - `swap.to = 0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3`, `value = 0`,
    `chainId = 11155111`
  - verifier verdict: **`SLIPPAGE_FIELD_MISSING`** (fail closed). The
    exhaustive diagnostics also report `UNALLOWED_FEE_TIER` (fee 100 not in
    `[3000]`).
  - A local **control** payload (fee 3000 + explicit per-hop floors, not the API
    calldata and never broadcast) passes the verifier (`ok`), proving the
    verifier implementation itself is correct.
- **Blockers for Stage B (must be resolved by a spec/API decision, not by
  weakening checks silently):**
  1. The API selects fee tier 100; R6 allows only `[3000]`. The API has no
     fee-tier filter. Options: relax the mandate/R6 allowlist to include 100
     (and re-derive `minAmountOut` from the fee-100 quote), or use the
     SwapRouter02 fallback with the 3000 pool.
  2. The API returns an empty `minHopPriceX36`; R3 requires a non-empty array.
     Options: obtain calldata that populates floors (e.g. build via the SDK
     `SwapRouter.encodeSwaps`/`RoutePlanner` with explicit floors), relax R3 to
     rely on `amountOutMin` only, or have the API return floors. The contract
     treats empty as "disabled", so accepting it would remove the per-hop
     protection R3 is meant to provide.
- **No broadcast:** no Permit2 approval and no swap was sent in Stage A.

## 2026-12-04 — PATCH #2b: calldata hardening, Stage B, Stage C

PATCH #2b supersedes the R3/R6 handling recorded above. The raw API finding is
unchanged; the verifier now distinguishes **CATCH** (raw payload blocked) from
**HARDEN** (rebuild with exact per-hop floors).

### R6 revised — fee tiers

`allowedFeeTiers = [100, 3000]`. The divergence check uses the fee tier decoded
from the actual path (via `v3Hops(quote)[0].fee`), never a constant.

Official Sepolia V3 Factory (source:
<https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments>,
retrieved 2026-12-04; "UniswapV3Factory" Sepolia column):

```text
0x0227628f3F023bb0B980b67D528571c95c6DaC1c
```

`Factory.getPool(USDC, WETH, fee)` results (recorded in evidence):

| fee | pool | liquidity |
| ---: | --- | ---: |
| 100 | `0xFeEd501c2B21D315F04946F85fC6416B640240b5` | `879618228743490` |
| 3000 | `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50` | `8797499961305152` |

The route used fee `100`; its liquidity is non-zero.

### R3 revised — CATCH then HARDEN

- **CATCH:** the raw `/v1/swap` payload decodes with `minHopPriceX36 = []` and
  the verifier blocks it with `SLIPPAGE_FIELD_MISSING`. It is never broadcast.
- **HARDEN:** `src/uniswap/harden.ts` decodes with
  `CommandParser.parseCalldata(cd, UniversalRouterVersion.V2_1_2)`, reuses the
  outer `commands` bytes unchanged, and re-encodes only the V3 exact-in input
  with a non-empty floor array. Non-V3 inputs are passed through byte-identical.
- **Floor derivation (BigInt only):** single-hop
  `floor = mandate.minAmountOut * 10n**36n / amountIn`. Multi-hop uses
  sequential QuoterV2 quotes; if a hop cannot be derived, hardening fails closed
  with `SLIPPAGE_FIELD_MISSING`.
- **Round-trip invariant:** decode raw and hardened calldata, compare every
  field except `minHopPriceX36`, the command sequence, and the `execute`
  deadline. Any other difference aborts. The recorded diff is exactly one field:
  `[] -> [21094405407212000000000000000000000000000000]`.
- **No `amountOutMin` raise:** if raw `amountOutMin < mandate.minAmountOut`, the
  hardener returns `BELOW_MIN_OUT`; the runner must re-request `/v1/swap` with
  the mandate slippage (0.5%).
- **1-wei rounding:** `checkSlippageFloors` now uses the exact per-hop ceiling
  `ceil(in * floor / 1e36)` rather than a product/floor, matching the router's
  `out * 1e36 / in >= floor` integer condition. This lets the spec's exact
  BigInt floor pass without a false `SLIPPAGE_FLOOR_TAMPERED`.

### Stage B execution (2026-12-04)

Fresh quote/mandate and fresh `/v1/swap`; no Stage A artifact was reused.

- Quote: API `amountOut = 21200407444435`; QuoterV2 fee `100` also
  `21200407444435`; divergence `0 bps`; `minAmountOut = 21094405407212`.
- Raw payload: `amountIn = 1000000`, `amountOutMin = 21094405407212`,
  `minHopPriceX36 = []`, execute deadline `1796357665`; verifier verdict
  `SLIPPAGE_FIELD_MISSING` (blocked, not broadcast).
- Hardened payload: one floor
  `21094405407212000000000000000000000000000000`; verifier `ok`.
- Permit2 approvals:
  - `USDC.approve(Permit2, max)`:
    `0x1931d7f1f4880145f0695511724e7e07da1a94cfc18e1a791b4dc8e6587af6d0`
  - `Permit2.approve(USDC, UR_2_1_2, amount, expiration)` from the API
    `permitTransaction`, spender verified:
    `0xf3a08da2cad67b012bd21eedb0fa31ac6afde17e1842c8fa7526709f446ee9ae`
- `eth_call` RAW: **success**. `eth_call` HARDENED: **success**.
- Broadcast only the HARDENED payload:
  `0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540`
  (block `12267139`, status success, gas used `281943`,
  <https://sepolia.etherscan.io/tx/0x20ae60b9047bcb18bdae831104519fa1e75c0de9ae268a52bfbec83b22af1540>).
- AGENT_B WETH delta `21200407444435` >= `minAmountOut` `21094405407212`.
- Pool state (fee 100) before/after: liquidity unchanged at
  `879618228743490`; `sqrtPriceX96` moved from
  `364816556690923093173592328499188` to
  `364814647147360341234987940986326`.
- Ledger `data/spend-ledger.json`: `2026-12-04` `0 -> 1000000` (1 USDC).
- Fallback (SwapRouter02 `exactInputSingle`): not used; recorded as verified
  but `used: false`.

### Stage C — offline attacks (no broadcast)

Run against the hardened payload; signing/broadcast calls `0`.

| # | Attack | Block code |
| ---: | --- | --- |
| 1 | weaken a floor | `SLIPPAGE_FLOOR_TAMPERED` |
| 2 | empty the array | `SLIPPAGE_FIELD_MISSING` |
| 3 | change effective recipient | `UNALLOWED_RECIPIENT` |
| 4 | inflate `amountIn` | `EXCEEDS_MAX_IN` |
| 5 | swap a path token | `UNALLOWED_TOKEN` |
| 6 | fee tier outside `[100,3000]` | `UNALLOWED_FEE_TIER` |
| 7 | deadline past mandate | `DEADLINE_PASSED` |
| 8 | unknown command | `UNALLOWED_COMMAND` |
| 9 | `apiQuote` diverging > 50 bps | `QUOTE_DIVERGENCE` |

All nine blocked; `data/uniswap-evidence.json` (`patch2b.stageC`) contains the
tampered calldata, expected code, actual code, and diagnostics.

### Feedback artifact

`FEEDBACK.md` records the observation in the required framing: for a single-hop
route the empty `minHopPriceX36` array is redundant with `amountOutMin` and is
not a loss-of-funds issue; it matters for multi-hop routes and integrators
relying on per-hop bounds. The document explicitly requests documentation of
when the API populates the field and asks the API to populate it for all V3
routes. No critical vulnerability is claimed.

## 2026-12-04 — PATCH #3b: canonical decoder parity, honest labels, RPC fallback

### Decoder ownership

- **One runtime decoder.** The browser and backend use the same pure-viem Universal
  Router parser in `src/uniswap/commands.ts` (`parseUniversalRouterCall`) and the same
  strict decoder in `src/core/calldata.ts` (`decodeCalldata`). No SDK code executes in
  the browser, and no browser-only decode fork exists.
- **WHY.** Before this patch the SDK parser was the reference implementation but the
  browser bundle could not carry it (ESM/CJS packaging and `node:module`/Buffer
  dependencies). Keeping one pure-viem implementation for both runtimes guarantees
  that the verdict the UI shows is produced by the exact code the backend and tests
  exercise. The SDK remains the independent oracle, but only in Node/CI.
- **Parity extension.** The pure parser now also decodes `V3_SWAP_EXACT_OUT`,
  `V2_SWAP_EXACT_IN`, and `V2_SWAP_EXACT_OUT` (including the 2.1.1+ `minHopPriceX36`
  array) so the differential corpus can cover commands the verifier deliberately does
  not allowlist. The verifier allowlist is unchanged: only `V3_SWAP_EXACT_IN` plus
  `SWEEP` / `TRANSFER` / `UNWRAP_WETH` can pass R4.

### How R2 is satisfied now

R2 previously relied on always calling the SDK parser with an explicit `V2_1_2`
version. It is now enforced by a **CI differential parity gate**:
`tests/decoder-parity.node.test.ts` imports
`CommandParser.parseCalldata(calldata, UniversalRouterVersion.V2_1_2)` from
`@uniswap/universal-router-sdk` via `createRequire` and compares it field-for-field
against the pure-viem decoder. Any mismatch, or any success/failure disagreement,
fails the suite and CI. The Node-only test is never imported by `ui/`, and
`scripts/scan-ui-build.mjs` rejects the SDK package name in `ui/dist`.

Compared fields: command list and order, command type, raw recipient, resolved
effective recipient (including `MSG_SENDER` / `ADDRESS_THIS`), `amountIn`,
`amountOutMin` (and exact-out `amountOut` / `amountInMax`), token path plus every
fee tier, every `minHopPriceX36` value and array length, deadline, `value`, `to`,
and `chainId`. The full decoded parameter map is also compared, so no extra field
can drift silently.

### Parity corpus (mandatory, 24 cases)

1. Real captured raw `/v1/swap` API payload (`minHopPriceX36 == []`).
2. Real captured hardened payload (non-empty floor array).
3. All nine recorded tampered attack payloads.
4. Synthetic V3 multi-hop paths with 2 hops and 3 hops.
5. `V3_SWAP_EXACT_OUT`.
6. `V2_SWAP_EXACT_IN` (carrying a 2.1.1 `minHopPriceX36` array) and
   `V2_SWAP_EXACT_OUT`.
7. Sentinel recipients `MSG_SENDER` (`0x…01`) and `ADDRESS_THIS` (`0x…02`).
8. `CONTRACT_BALANCE` amount sentinel.
9. `V3_SWAP_EXACT_IN` followed by `SWEEP` + `TRANSFER` + `UNWRAP_WETH`.
10. Truncated envelope, garbage bytes, truncated V3 input: **both** decoders reject.
11. Unknown command byte: **both** decoders reject.

### Parity result

```text
parity corpus: 24 cases, 0 mismatches
finding check: SDK minHopPriceX36=[] and runtime minHopPriceX36=[]
parity fuzz:   240 payloads, 0 mismatches
parity total:  264 comparisons, 0 mismatches
```

The deterministic fuzz generator uses a fixed LCG seed and emits valid V3 exact-in,
V3 exact-out, V2 exact-in, V2 exact-out, and settlement-command payloads. Any success
in either decoder where the other throws is a test failure; assertions were not
weakened to obtain parity.

### Honest UI labelling and RPC resilience

- The old "SDK Call" inspector tab is replaced by **Decoders**, with separate panels:
  "Runtime decoder (pure-viem) — what actually runs here" and "Reference decoder
  (@uniswap/universal-router-sdk V2_1_2) — enforced in CI parity". The reference panel
  shows recorded reference values that the Node/CI parity gate proves equal to the SDK;
  the SDK is never implied to execute in the browser.
- Sepolia reads use `fallback([publicnode, drpc, 1rpc])` with retries and backoff.
  If every provider fails, the UI shows an explicit `RECORDED — live RPC unavailable`
  badge and renders the recorded snapshot; recorded values are never labelled LIVE.
- Evidence rows are deduplicated by transaction hash, so the AgentRegistry entries
  have a single source and stable key. Fleet `agentId` text no longer breaks
  mid-token.

## 2026-12-06T16:07Z — VeriGate TASK-00 STEP 0 discovery (Concordium testnet)

Read-only discovery against `https://agent-registry-mcp.concordium.com/mcp` (JSON-RPC 2.0).
No wallet, signing, or broadcast code was written. Existing `src/` and `tests/` were not
modified. The previous MandateFleet TASK-00 spec was preserved at
`specs/mandatefleet/TASK-00.md`; the new VeriGate spec is `specs/TASK-00.md`.

### Endpoint handshake + tools/list

- `initialize` returned protocol `2024-11-05`, server
  `concordium-agent-registry-mcp` version `0.1.0`, capability `tools.listChanged=false`.
- `tools/list` returned **41 tools**. Every tool and its `inputSchema` is stored verbatim
  in `specs/concordium-tools.json`. Tool names:

```text
agent_by_external_reference, agent_by_token_address, agent_history, agent_of,
agent_registry_capabilities, agents_by_owner, build_agent_badge, build_agent_card,
build_cis8_canonical_bytes, build_cis8_register, build_cis8_revoke,
build_cis8_update_metadata, build_register, build_revoke, build_set_agent_uri,
build_set_agent_wallet, build_set_external_reference, build_set_external_registries,
build_set_metadata, build_transfer, build_transfer_admin, build_update_operator,
build_upgrade, check_account_badges, check_badge, contract_info, get_agent_wallet,
get_agent_wallet_nonce, get_badge_json, get_metadata, is_active, list_agents,
network_status, owner_of_key, parse_token_address, recent_registrations,
recent_transfers, search_agents, set_agent_wallet_canonical_bytes, token_address,
verify_agent_card
```

### Exact contract_info output (`{ "network": "testnet" }`)

```json
{
  "network": "testnet",
  "network_name": "Concordium TestNet",
  "cis8004_contract": {
    "index": 12802,
    "subindex": 0
  },
  "cis8004_module_ref": "0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb",
  "cis8004_admin": "3whdieGHx43KKRwQYbC5pAUdmWZ61B7yreNRU9i36MtdCvajR8",
  "cis8_contract": {
    "index": 12801,
    "subindex": 0
  },
  "cis8_module_ref": "3236c12fade1b559935906df2e0e43a372234eac5d40599d6e6cb12cdd6b9afd",
  "supported_standards": [
    "CIS-0",
    "CIS-2",
    "CIS-8004"
  ],
  "explorer_base": "https://testnet.ccdscan.io"
}
```

Confirmed values:

| Field | Value |
| --- | --- |
| CIS-8004 contract | index `12802`, subindex `0` |
| CIS-8004 module ref | `0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb` |
| CIS-8 contract | index `12801`, subindex `0` |
| CIS-8 module ref | `3236c12fade1b559935906df2e0e43a372234eac5d40599d6e6cb12cdd6b9afd` |
| CIS-8004 admin account | `3whdieGHx43KKRwQYbC5pAUdmWZ61B7yreNRU9i36MtdCvajR8` |
| Explorer base | `https://testnet.ccdscan.io` |

The server did **not** return literal contract addresses; it returned index/subindex
pairs. No address was inferred or guessed.

### Exact network_status output (`{ "network": "testnet" }`)

```json
{
  "network": "testnet",
  "node_url": "https://grpc.testnet.concordium.com:20000",
  "latest_block_height": 51757036,
  "latest_block_hash": "f29feababb21b7bac5a374384695fcfd9b22263da78970a983824db6c83a93d6",
  "indexer_url": "http://127.0.0.1:4400"
}
```

`network_status`'s tool description states that `latest_block_height` / `latest_block_hash`
are the **latest finalised block**. At discovery time that was:

- finalised block height: `51757036`
- finalised block hash: `f29feababb21b7bac5a374384695fcfd9b22263da78970a983824db6c83a93d6`
- gRPC endpoint: `https://grpc.testnet.concordium.com:20000`
- indexer URL as reported by the server: `http://127.0.0.1:4400`

The indexer URL is a server-local address, not a publicly reachable endpoint.

### Exact agent_registry_capabilities output (`{ "network": "testnet" }`)

```json
{
  "network": "testnet",
  "available_tools": [
    "agent_by_external_reference",
    "agent_by_token_address",
    "agent_history",
    "agent_of",
    "agent_registry_capabilities",
    "agents_by_owner",
    "build_agent_badge",
    "build_agent_card",
    "build_cis8_canonical_bytes",
    "build_cis8_register",
    "build_cis8_revoke",
    "build_cis8_update_metadata",
    "build_register",
    "build_revoke",
    "build_set_agent_uri",
    "build_set_agent_wallet",
    "build_set_external_reference",
    "build_set_external_registries",
    "build_set_metadata",
    "build_transfer",
    "build_transfer_admin",
    "build_update_operator",
    "build_upgrade",
    "check_account_badges",
    "check_badge",
    "contract_info",
    "get_agent_wallet",
    "get_agent_wallet_nonce",
    "get_badge_json",
    "get_metadata",
    "is_active",
    "list_agents",
    "network_status",
    "owner_of_key",
    "parse_token_address",
    "recent_registrations",
    "recent_transfers",
    "search_agents",
    "set_agent_wallet_canonical_bytes",
    "token_address",
    "verify_agent_card"
  ],
  "unavailable_tools": [],
  "backends": {
    "chain": {
      "grpc_endpoint": "https://grpc.testnet.concordium.com:20000",
      "cis8004_contract": "12802,0",
      "cis8_contract": "12801,0"
    },
    "indexer": {
      "configured": true,
      "url": "http://127.0.0.1:4400"
    }
  }
}
```

### STEP 0 result

- `contract_info` succeeded; testnet is configured.
- `unavailable_tools` is empty.
- No tool returned a literal contract address, so none is recorded.
- Nothing was written to chain. No wallet or broadcast code was added.

## 2026-12-06T16:30:52Z — VeriGate PATCH #0b G0 + G1 (read-only)

`scripts/ccd-preflight.ts` ran against Concordium testnet with **no transaction broadcast**.
It printed no private key material.

### G0

- `@concordium/web-sdk` installed: `12.1.0`.
- `.env` supplied `CONCORDIUM_NETWORK=testnet`, `CONCORDIUM_ACCOUNT`,
  `CONCORDIUM_SIGNING_KEY`, `GRPC_ENDPOINT`, `MCP_BASE`, and `AGENT_PRIVATE_KEY`.
  Presence was checked; values were not printed.
- MCP endpoint: `https://agent-registry-mcp.concordium.com/mcp`.
- gRPC endpoint: `https://grpc.testnet.concordium.com:20000`.

### G1 — account

| Field | Value |
| --- | --- |
| Account | `3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E` |
| Balance | `20000` CCD (`20000000000` microCCD) |
| Available balance | `20000` CCD |
| Nonce | `1` |
| Credential threshold | `1` |
| Credentials | index `0`, version `0`, type `normal`, identity provider `0`, threshold `1`, key count `1` |
| TESTNET ID credential present | `true` |

### G1 — genesis and CAIP prefix

```text
genesis_hash        = 4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796
first32_hex         = 4221332d34e1694168c2a0c0b3fd0f27
caipPrefix          = ccd:4221332d34e1694168c2a0c0b3fd0f27
mainnet (forbidden) = 9dd9ca4d19e9393877d2c44b70f89acb
last_finalized_block_height = 51757736
```

The derived `caipPrefix` is **not** the mainnet prefix. The card builder returned the same
genesis hash and `ccd:4221332d34e1694168c2a0c0b3fd0f27` prefix.

### G1 — fee estimate

With `30,000` execution NRG and the live chain parameters,
`estimateFeeMicroCcd` returned `318735260` microCCD.

### G1 — idempotency

`agents_by_owner` for the configured account returned:

```json
{
  "network": "testnet",
  "count": 0,
  "total": 0,
  "agents": []
}
```

No existing agent is owned by this account; registration is not a duplicate.

### G1 — exact target contracts and receive names

All values below came from live MCP builder output, not guesses:

| Builder | Contract | Receive name |
| --- | --- | --- |
| `build_register` | `12802,0` | `CIS-8004.register` |
| `build_set_agent_uri` | `12802,0` | `CIS-8004.setAgentURI` |
| `build_set_agent_wallet` | `12802,0` | `CIS-8004.setAgentWallet` |
| `build_set_external_reference` | `12802,0` | `CIS-8004.setExternalReference` |
| `build_cis8_canonical_bytes` | `12801,0` | (off-chain canonical bytes) |
| `build_cis8_register` | `12801,0` | `CIS-8.registerExternalKey` |

Builder notes:

- CIS-8004 `token_id` is wire-encoded as CIS-2 `TokenIdU64`:
  `[0x08][8 little-endian bytes]` (9 bytes).
- `build_register` with no optional fields encodes
  `parameter_hex = 00000000000000`.
- `build_cis8_canonical_bytes` returned `byte_length = 257`, prefix
  `CIS-8/v1/canonical`, and the testnet genesis hash above. The external key is
  `eip155:11155111` / `secp256k1-uncompressed` / AGENT_A's 65-byte raw uncompressed key
  (`04...`, 130 hex chars), proof scheme `ethereum-personal-sign`.
- `build_set_agent_wallet` expects the 162-byte canonical message from
  `set_agent_wallet_canonical_bytes`, signed with plain ed25519 by the new wallet's account
  key. The script's zero-byte placeholder was only used to print the payload shape.

### How `external_reference` attaches to CIS-8004

`CIS-8004` stores an `ExternalReference` enum. The `Cis8` variant is:

```text
{
  contract_address: { index: 12801, subindex: 0 },
  kind: "Cis8",
  key: { namespace, key_type, public_key_hex }
}
```

It can be set atomically at registration via `build_register.external_reference` (receive
`CIS-8004.register`) or afterwards via `build_set_external_reference` (receive
`CIS-8004.setExternalReference`). Lookup is `agent_by_external_reference`. The MCP tool
description warns that the `Cis10` variant currently rejects on live DevNet/TestNet.

### G0/G1 result

**PASS.** Read-only only; no transaction was broadcast.

## 2026-12-06T16:31Z — VeriGate PATCH #0b Step C (card pass 1, pre-mint)

`scripts/ccd-card-v1.ts` called `build_agent_card` on testnet and wrote the first-pass card
to `ui/public/cards/v1.json`. No transaction was built or broadcast.

- `agent_uri`: `https://vektorg.github.io/verigate/cards/v1.json`
- Card bytes: `3300`
- `x402Support`: `false`
- `active`: `true`
- Badge `params.tokenAddress`: `null`
- MCP builder's hash of its own returned card JSON:
  `81856daeec73370e8a91980571a3bc3e6be42bc4fe0fc5e3737ef9ade43dbb3f`
- **SHA-256 of the exact served bytes in `ui/public/cards/v1.json`:
  `896300c1d2c5740e66c13de807ae138f86bd76b4ca2313b9113c62b9a8bfb48f`**

Why the hashes differ: the MCP `build_agent_card` schema does not expose
`x402Support`/`active`, so VeriGate adds those two required first-pass fields and writes a
deterministic, key-sorted canonical JSON document. The hash that must be pinned on-chain is
the hash of the **served bytes** (`8963…b48f`), not the builder's pre-augmentation hash.
The same rule applies to `v2.json`: host the exact bytes, hash the exact response, then pin
that hash with `setAgentURI`.

The operator must push `v1.json` and confirm the live URL returns these exact bytes before
Step D broadcast.

## 2026-12-06T17:29:48Z — VeriGate PATCH #0b Step D (register) + Step E (card pass 2)

### Pre-flight fetch-back

`https://vektorg.github.io/verigate/cards/v1.json` returned HTTP `200` with `3300` bytes.
SHA-256 of the raw response body was
`896300c1d2c5740e66c13de807ae138f86bd76b4ca2313b9113c62b9a8bfb48f`, matching the Step C
recorded hash.

### Step D — register on Concordium testnet

- Idempotency pre-check: `agents_by_owner` returned `count: 0` before registration.
- Contract / receive: `12802,0` / `CIS-8004.register`.
- `agent_uri`: `https://vektorg.github.io/verigate/cards/v1.json`.
- `metadata_hash_hex`: the served v1 hash `8963…b48f`.
- Nonce: `1`; expiry: `now + 300 s`; suggested execution NRG: `30000`.
- Fee estimate printed before signing: `321163165` microCCD.
- Signing used `CONCORDIUM_SIGNING_KEY`; the key value was never printed or persisted.
- Register tx: `ef7bb4004c0bba4e0ea6fbd71b53e3eb37e048bc4aba82346c26745858820056`
- CCDScan: <https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=ef7bb4004c0bba4e0ea6fbd71b53e3eb37e048bc4aba82346c26745858820056>
- Finalised block: `6a934236d439992c62ab4047982d5163c4c4baf6e9f863835094ecc71b2b0cc1`;
  finalised cost `25981811` microCCD.
- Minted `token_id`: `1834`.
- `token_address` MCP `token_address` and `@concordium/web-sdk` `tokenAddressToBase58`
  both returned `JyP9UgQ9qgJz4j5ahR1gb`; `agent_of(1834)` returned the same value.
- Balance after: `19974.018189` CCD (`19974018189` microCCD), nonce `2`.
- During execution the SDK helper `awaitFinalization` was found to pass a `0x`-prefixed
  string to `TransactionHash.fromHexString`, which produced a zero-length buffer. The
  helper now strips the prefix and validates 32-byte hex. The already-submitted tx was
  resumed by hash; it was **not** re-sent.

### Step E — post-mint card

`get_badge_json` returned the Concordium badge `extension` and a
`registrations_entry` of `{ agentId: 1834, agentRegistry: ccd:4221332d34e1694168c2a0c0b3fd0f27:12802.0 }`.

- The pre-existing `concordium-badge/v1` extension was replaced with the returned
  extension.
- `registrations` now contains the returned entry.
- `x402Support: false` and `active: true` were kept. No other v1 fields were changed
  (including the card `url`; the task required changing nothing else).
- Every `ccd:` string in the extension params and registrations entry was asserted to
  start with `ccd:4221332d34e1694168c2a0c0b3fd0f27`; contract references were asserted
  to be only `12801.0` / `12802.0`. The mainnet prefix `9dd9ca4d…` and indices
  `10082`/`10081` are rejected.
- `ui/public/cards/v2.json`: `3300` bytes, **SHA-256
  `02a05ed1121de36d713b448b404bcd955bcb83371caf66e44df03e2d4ec3d741`**.
- Evidence persisted to `data/ccd-evidence.json` (force-added because `data/` is ignored).

**Paused before Step F.** No `setAgentURI`, `setAgentWallet`, CIS-8, revoke, or other
transaction was broadcast.

## 2026-12-06T18:02Z — VeriGate PATCH #0b Phase 2B Steps F–K

### Pre-flight fetch-back (Step F gate)

`https://vektorg.github.io/verigate/cards/v2.json` returned HTTP `200` with `3300` bytes.
SHA-256 of the exact raw response body was
`02a05ed1121de36d713b448b404bcd955bcb83371caf66e44df03e2d4ec3d741`, exactly the
recorded v2 hash. The local `ui/public/cards/v2.json` bytes hash to the same value.

### Step F — `CIS-8004.setAgentURI`

- Contract / receive: `12802,0` / `CIS-8004.setAgentURI`.
- `agent_uri`: `https://vektorg.github.io/verigate/cards/v2.json`.
- `metadata_hash_hex`: `02a05ed1121de36d713b448b404bcd955bcb83371caf66e44df03e2d4ec3d741`.
- Nonce `2`; expiry `now + 300 s`; suggested execution NRG `30000`; estimated fee
  `320700040` microCCD.
- Tx: `6489d69178bcdc522fd51573faf1cac2443aa92c52682ef03a28b9fd012a0aac`
  <https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=6489d69178bcdc522fd51573faf1cac2443aa92c52682ef03a28b9fd012a0aac>
- Finalised block `40c227af0e795b5aa69698e3fa00fa55af92da3e3dc503199c4f9df9334e5135`;
  finalised cost `19863846` microCCD.
- Read-back: `agent_of(1834)` returns the v2 URI and the exact v2 metadata hash.
- The first submission's finalisation print hit a BigInt serialisation bug after the
  transaction was already sent. No retry was made; the existing tx was resumed by hash.
  The helper now serialises finalisation safely.

### Step G — card and badge verification

- `verify_agent_card(1834, fetch=true)` returned `match: true`; served hash equals the
  on-chain hash.
- `check_badge(JyP9UgQ9qgJz4j5ahR1gb)` returned `badge_valid: true`,
  `checks.extension_conformant: true`, `checks.verification_present: true`,
  `issues: []`, and all other `checks` fields `true`.

### Step H — `CIS-8004.setAgentWallet` (blocked; operator decision: skip)

The deployed contract only accepts a Base58 Concordium `AccountAddress` as `new_wallet`
and verifies a plain ed25519 proof from that account. AGENT_A is an Ethereum address
(`0x55e6b3638fF4191dC5824120103Ebe90aA2388f6`) with a secp256k1 key, so the requested
operation is not representable:

```text
set_agent_wallet_canonical_bytes(new_wallet=0x55e6...88f6)
=> config error: new_wallet `0x55e6...88f6` not a valid Base58
```

The operator chose to skip Step H rather than fabricate an unsupported encoding.
`get_agent_wallet(1834)` remains the owner account
`3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E` (the registration default).
No `setAgentWallet` transaction was broadcast. The EVM wallet is proven instead through
the CIS-8 external-key binding below.

### Step I — `CIS-8.registerExternalKey`

- Contract / receive: `12801,0` / `CIS-8.registerExternalKey`.
- External key: `eip155:11155111` / `secp256k1-uncompressed` / AGENT_A public key
  `0498cfe970a70b264a31627e86a077409cc6078da8ec5f1db50e53850f1aa75bbd40d0f2dbaca4de928115609ed00dace9893f3a43e382a456d2b7f026d059a761`
  (130 hex chars, starts `04`).
- Canonical bytes: `257` bytes, SHA-256
  `769f5eac7eab4738d2b423235cd52c5dd28e1dc6e385e0d0305889443e4c6462`.
- Proof: `ethereum-personal-sign` over the raw canonical bytes with `AGENT_PRIVATE_KEY`;
  signature hex length `130`. No key material was printed or persisted.
- Nonce `3`; suggested execution NRG `30000`; estimated fee `322001720` microCCD.
- Tx: `c0ae18cdfbe4fd0c2454e01b7583abe58a9beb3985ec031e23ebd363e9c117f0`
  <https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=c0ae18cdfbe4fd0c2454e01b7583abe58a9beb3985ec031e23ebd363e9c117f0>
- Finalised block `0c06572ae18697e3a818253799197c79c9f8a73b221d5989a267483f26c89fd7`;
  finalised cost `23927627` microCCD.
- Read-back: `owner_of_key` returns owner `3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E`,
  `proof_scheme: ethereum-personal-sign`, `status: Active`. The registry normalises the
  external key to the compressed secp256k1 form (`0398...a75bbd`).

### Step J — `CIS-8004.setExternalReference`

- Reference: CIS-8 contract `12801,0`, `kind: Cis8`, key namespace
  `eip155:11155111`, type `secp256k1-uncompressed`, AGENT_A public key above.
- Nonce `4`; suggested execution NRG `30000`; estimated fee `320318875` microCCD.
- Tx: `c35cce2d54135359f964f5517c4a3e37c2db81c8d39fcb14748024f861c896c3`
  <https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=c35cce2d54135359f964f5517c4a3e37c2db81c8d39fcb14748024f861c896c3>
- Finalised block `f2050b027339cf53c1cfd2c01d9aed915dabb9870a58690b0ef7acb830913c1e`;
  finalised cost `32950883` microCCD.
- Read-back: `agent_by_external_reference` resolves to token `1834`
  (`JyP9UgQ9qgJz4j5ahR1gb`), status `Active`.

### Step K — verification summary

- `caipPrefix`: `ccd:4221332d34e1694168c2a0c0b3fd0f27` (not mainnet).
- Agent `1834`: `Active`; card match `true`; badge valid `true`, conformant `true`,
  verification present `true`, `issues: []`.
- `agentWallet`: `3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E` (Step H skipped).
- CIS-8 owner: configured account; `owner_of_key` status `Active`;
  `agent_by_external_reference` token `1834`.
- Remaining balance after all transactions: `19897.275833` CCD
  (`19897275833` microCCD), nonce `5`.
- Transaction links are recorded in `data/ccd-evidence.json` under `register`,
  `set_agent_uri`, `cis8_register`, and `set_external_reference`.

## 2026-12-07 — TASK-01 VeriGate identity gate

### Repo identity

- `package.json` and the root lockfile package name are now `verigate`; scripts and
  dependencies are unchanged.
- The inherited MandateFleet TASK-01 spec was preserved at
  `specs/mandatefleet/TASK-01.md`; the new VeriGate TASK-01 spec is
  `specs/TASK-01.md`.
- README now separates what was inherited from MandateFleet (mandate, policy, calldata,
  hardening, verifier, ledger, browser console) from what was built for VeriGate
  (CIS-8004/CIS-8 identity, badge checks, MCP/gRPC clients, identity gate, pipeline).

### Gate contract

- `src/ccd/gate.ts` returns `{ allowed, code, reasons, snapshot }` over the fixed
  `IdentityVerdictCode` set `IDENTITY_VERIFIED`, `IDENTITY_REVOKED`,
  `CARD_HASH_MISMATCH`, `BADGE_INVALID`, `KEY_NOT_BOUND`.
- Checks are sequential and first-failure-wins:
  1. `is_active(agentTokenId)`;
  2. `verify_agent_card(tokenId, fetch=true)`;
  3. `agent_of` for the badge token address, then `check_badge(tokenAddress)` requiring
     `badge_valid`, `extension_conformant`, `verification_present`, and empty `issues`;
  4. `owner_of_key` (namespace `eip155:11155111`, type `secp256k1-uncompressed`) must be
     `Active` and owned by the agent's Concordium owner, and
     `agent_by_external_reference` must resolve to the same token id.
- Provider errors fail the check in progress; they never become a pass.
- The provider surface is read-only and maps one-to-one to MCP read tools. The live
  adapter is `createMcpIdentityProvider(client)`.
- The gate accepts and stores only public material: EVM address, uncompressed public key,
  token id, and namespace. No private key enters the gate.
- `IDENTITY_VERIFIED` returns `reasons: []`; failures return human-readable reasons plus
  a `snapshot` of every read value and four boolean checks.

### Verifier integration

- `src/verigate/pipeline.ts` runs the identity gate first, then the inherited
  `verifyUniswapSwap`, and only then may call the injected EVM signing callback.
- On identity failure, `signingCalls === 0`; the pipeline does not even run swap
  verification.
- Legacy `verifySwap` / `verifyUniswapSwap` accept `identityGate` as an opt-in option
  with `enabled?: boolean`. Omitting it preserves every MandateFleet call signature and
  test.
- Identity codes were added to the shared `ReasonCode` enum so existing trace handling
  can carry them; existing code strings are unchanged.

### Offline tests

`tests/ccd/gate.test.ts` adds 13 tests: verified happy path, revoked agent, card mismatch,
invalid badge, non-empty badge issues, unbound key, wrong key owner, non-Active key,
mismatched external reference, strict-order short-circuit, legacy opt-in/opt-out, and
malformed namespace rejection. Every rejection asserts `signingCalls === 0`.

### Live read-only check

`scripts/ccd-gate-check.ts` ran against Concordium testnet on 2026-12-07 with no
transaction built, signed, or broadcast:

- AGENT_A `0x55e6b3638fF4191dC5824120103Ebe90aA2388f6`, token `1834`:
  `IDENTITY_VERIFIED`, status `Active`, card hash match `true`, badge valid, CIS-8
  key owner `3zPcrWdCByHSw2CS2DGHco4LTkgNvw4jtdNtit4Sk6sKXjev1E`, external reference
  token `1834`, 0 signing calls.
- AGENT_B `0x27F1E5619AA4b7AA6106Be1eA7d131cB918fA32f`, token `1834`:
  `KEY_NOT_BOUND`, 0 signing calls (`owner_of_key` and
  `agent_by_external_reference` both returned null).
- Agent `1834` remains `Active`. No `CIS-8004.revoke` was built or broadcast.

## 2026-12-07 — TASK-02 Article 12 audit, Merkle anchor, and live revoke proof

### Spec and safety

- The inherited MandateFleet TASK-02 spec was preserved at
  `specs/mandatefleet/TASK-02.md`; the new VeriGate spec is `specs/TASK-02.md` and was
  committed before any source file.
- Primary agent `1834` was never revoked. The live revoke target is disposable canary
  `1979`. Both scripts assert `tokenId !== "1834"` before building a revoke payload.

### Audit journal (`src/ccd/audit.ts`)

- `AuditEntry.entryHash` is SHA-256 over compact, recursively key-sorted JSON of the
  entry with `entryHash` removed. Object insertion order cannot change the hash.
- The Merkle tree is binary SHA-256 over `entryHash[]`; an odd node at any level is
  promoted unchanged. Empty input is rejected rather than given a synthetic root.
- Proofs carry sibling `{ position, hash }` steps. Verification recomputes the root
  from the caller-supplied leaf and rejects both a changed leaf and a changed sibling.
- Article 12 JSON embeds `regulation`, `generatedAt`, `entryCount`, `merkleRoot`,
  `anchor`, and the entries. CSV is RFC-4180 with CRLF, a header row, and quote
  doubling.

### Counterparty badges (`src/ccd/counterparty.ts`)

- `checkCounterpartyAccount` treats an input as a badge token when MCP
  `parse_token_address` resolves it, otherwise as an account. Accounts require at
  least one owned agent and every agent `badge_valid === true` with no issues. Token
  addresses require `badge_valid === true` and no issues. Provider errors propagate.
- The live provider exposes only `parse_token_address`, `check_account_badges`, and
  `check_badge`; there is no transaction surface.

### Live canary revoke proof

- Canary registration (`CIS-8004.register`, contract `12802,0`) used
  `https://vektorg.github.io/verigate/cards/v1.json` and its served-bytes SHA-256
  `896300c1d2c5740e66c13de807ae138f86bd76b4ca2313b9113c62b9a8bfb48f`.
- Register tx: `3dcc48c67195acb9b36e44c9d3fc803d9b0ff53b490ae76a93eee3daf3602b9a`.
  The indexer briefly returned no owned agents, so the canary token id was recovered
  from the `Registered` event (`event_tag 240`) and confirmed with `agent_of`:
  `canary_token_id = 1979`, token address `JyP9XR6yuRdZNpXqrUJpy`.
- `is_active(1979)` was `true` before the revoke. `CIS-8004.revoke` tx:
  `0271c3ebb1b189851e023584e5bf4321d7df4c3b9dea66cef28e1a3278c1f91b`.
  `is_active(1979)` is now `false`/`Revoked`.
- The live gate returned `allowed: false`, `code: "IDENTITY_REVOKED"`,
  `signingCalls: 0`, failing at the first check as intended.
- A just-submitted transaction can briefly return `transaction not found` from
  `waitForTransactionFinalization`. `awaitFinalization` now re-polls that condition
  until the original timeout; it never re-submits. The script also persists a
  submitted revoke hash before waiting and supports `--revoke-tx` resume.
- Agent `1834` remained `Active` before and after the proof.

### On-chain audit anchor

- `build_set_metadata` and `get_metadata` schemas were read from
  `specs/concordium-tools.json` before building: `token_id`, `key`,
  `value_hex` (arbitrary bytes hex), `sender`, `network`.
- The anchored journal has three real entries: AGENT_A `IDENTITY_VERIFIED`, AGENT_B
  `KEY_NOT_BOUND`, and canary `IDENTITY_REVOKED`. `mandateHash` is the SHA-256 of the
  canonical public gate snapshot for that decision.
- Merkle root:
  `8ae3026ec58342371d41816263a514257fc3ad57ee235cc42757e4bb01fe3ffc`.
- First attempt passed the 32 raw root bytes as `value_hex`; the live contract rejected
  with `InvalidMetadata` `-7208`. Per the CIS-8004 spec, `-7208` is an
  implementation-defined metadata encoding/value limit. Storing the 64-character hex
  root as UTF-8 ASCII bytes was accepted. `get_metadata` returns those bytes as hex
  plus `value_text` equal to the root, so the readback was decoded and compared.
- `CIS-8004.setMetadata` tx:
  `c1cf683406da24670fc252bee43f7414652a6dbbb02c66b842cd0c6f340e3b41`
  (`nonce 8`, expiry now + 300 s, estimated fee `327993923` microCCD, finalised).
  Metadata key `verigate.audit.merkle_root`; readback `MATCH`.
- Remaining balance after all TASK-02 transactions:
  `19815.85195` CCD (`19815851950` microCCD), nonce `9`.
- Artifacts: `data/audit-article12.json`, `data/audit-article12.csv`,
  `data/ccd-evidence.json` (`canary_agent`, `audit_anchor`).

### Validation

- `npm test`: 27 files, 206 tests passed (192 existing + 14 new offline audit tests).
- `npx tsc --noEmit`: clean. `npm --prefix ui run build` and
  `node scripts/scan-ui-build.mjs`: clean.
