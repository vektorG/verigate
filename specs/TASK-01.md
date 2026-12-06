# TASK #1 — ENSv2 identity layer on Sepolia (ETHGlobal Agentic Markets, ENS prize)
Hours 8-18 of the 72h window. TASK #0 core must stay green. Granular commits.

## STEP 0 — BLOCKING ABI/CONST DISCOVERY (cap 45 min, then report blocker)
Do NOT guess any ABI, function signature, or role constant. Obtain from:
 - docs.ens.domains/ensv2/permissioned-resolver  (setter names for text/data/address,
   role constants incl ROLE_SET_TEXT = 1<<4, grantSetterRoles/grantRootRoles signatures,
   how the `setter` calldata argument is constructed)
 - docs.ens.domains/ensv2/eth-registrar  (commit/reveal/register signatures, ERC20
   payment param, duration units, min wait, max commitment age)
 - docs.ens.domains/learn/deployments  (canonical Sepolia addresses)
 - docs.ens.domains/ensip/25, /26, /28, /31  (record key formats)
 - ERC-7930 spec (interoperable address binary format)
 - Sepolia explorer verified source for each address below, if docs are ambiguous
Record every ABI/signature in specs/DECISIONS.md WITH its source URL + retrieval date.
Fallback ladder if docs are insufficient: ens-cli (embeds ABIs) -> @ensdomains/ensjs
wallet/v2 helpers -> raw viem with ABI fetched from verified source.
If after 45 min the registrar or resolver ABI is still unknown: STOP, report exactly
what is missing. Do not invent signatures.

## Canonical Sepolia addresses (pin these, comment the source)
ETHRegistrar        0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3
ETHRegistry         0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4
UniversalResolverV2 0x24e1d8e068620b647ca097f961a61055f4f42d72
PermissionedResolverImpl 0x115eb53f0c60696633855f90b138178fb40b2b2c
MockUSDC (6 dec)    0x240b0316df57887dbbe58b586508b19e633a14aa
Universal Resolver is a proxy at the SAME address on mainnet and Sepolia; supported
libraries ship it. Selecting the sepolia chain is the only configuration needed.

## Files
src/ens/addresses.ts   constants + source comments
src/ens/dns.ts         name -> DNS bytes (toHex(packetToBytes(normalize(name)))),
                       namehash, labelhash
src/ens/erc7930.ts     encode/decode interoperable addresses
src/ens/keys.ts        record key builders for ENSIP-25/26/28/31
src/ens/consent.ts     ENSIP-28 EIP-712 Consent sign + recover
src/ens/registration.ts mint MockUSDC, approve registrar, commit, reveal
src/ens/resolver.ts    deploy per-name resolver, point name, batch setRecords
src/ens/roles.ts       EAC grants + setter-calldata builder
src/ens/resolve.ts     read back via viem
contracts/AgentRegistry.sol  minimal on-chain agent registry (see below)
scripts/ens-register.ts | ens-records.ts | ens-isolation.ts | ens-verify.ts
tests/erc7930.test.ts | dns.test.ts | keys.test.ts | consent.test.ts
data/ens-evidence.json
specs/TASK-01.md (this spec, committed first), update DECISIONS.md + AI_USAGE.md

## Names
Register TWO independent second-level names, each >= 5 characters (5+ = $8/year;
4 chars = $160, 3 = $640 — do not use short names):
  mfleet-alpha.eth  -> AGENT_A address
  mfleet-beta.eth   -> AGENT_B address
Duration 1 year. Pay in MockUSDC. Names may be renamed by the operator before
registration but must stay >= 5 chars.

## Registration flow
1. MockUSDC.mint(OWNER, 100_000_000n)   // 100 USDC, 6 decimals, mint has no ACL
2. MockUSDC.approve(ETHRegistrar, needed)
3. commit -> wait >= 65s -> reveal. Respect max commitment age from Step 0.
   ERC20 payment path: do NOT send native value with the registration.
4. Cache by LABELHASH. Never by ERC1155 tokenId (token IDs are mutable).

## Per-name resolvers (this is the point of the task)
Deploy a SEPARATE Permissioned Resolver instance for EACH name and point the name
at it. Name ownership alone grants NO resolver roles; the account that registers a
name and deploys its resolver holds the roles.
Before every write batch, RE-LOOKUP the resolver the name currently uses. Never
cache a resolver address across configuration changes.

## Minimal AgentRegistry.sol (Solidity ^0.8.24, no external deps)
registerAgent(address agent, string cardURI) returns (uint256 agentId)
ownerOf(uint256 agentId) view returns (address)
agentCard(uint256 agentId) view returns (string)
event AgentRegistered(uint256 indexed agentId, address indexed owner, address agent, string cardURI)
Deploy on Sepolia. Register BOTH agents. This makes the ENSIP-25 record point at a
REAL registry entry, not a cosmetic value.

## Records to set (per name), via resolver multicall
- address record: coinType 60, the agent's address. Without this the name resolves null.
- text agent-context: JSON describing the agent role + policy summary + version
- text agent-endpoint[web]: a URL that ACTUALLY resolves (repo or Pages URL).
  NEVER write a non-resolving URL. agent-endpoint[mcp] / [a2a] are DEFERRED to
  TASK #3 when a real endpoint exists — do not fabricate them now.
- text agent-registration[<erc7930 of AgentRegistry>][<agentId>] = "1"   (ENSIP-25)
- data accounts[11155111] = abi.encode(address agent)                    (ENSIP-28)
- data accounts[11155111][<0x + lowercase agent addr>] =
    abi.encode(uint256 expiresAt, bytes signature)                       (ENSIP-28)
  Consent EIP-712: domain { name: "ENS Name Owned Accounts", version: "1",
  chainId: 11155111 }; struct Consent{ bytes32 node; uint256 accountChainId;
  address account; uint256 expiresAt }. node = NAMEHASH of the name.
  Sign with the agent's own key (the account consenting), not the owner's.
- data payment-preference = CONCATENATION of ERC-7930 addresses, no separators,
  order = preference: Sepolia USDC first, then Sepolia WETH.               (ENSIP-31)
chainId in keys is base-10, no leading zeros.

## ERC-7930 encoder — mandatory test vectors
Format: version(2) | chainType(2) | chainRefLen(1) | chainRef(n) | addrLen(1) | addr(20)
Must reproduce EXACTLY the two documented mainnet vectors:
  USDC mainnet   -> 0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48
  native mainnet -> 0x00010000010100
Our Sepolia vectors (chainId 11155111 = 0xaa36a7, 3 bytes):
  USDC -> 0x0001000003aa36a7141c7d4b196cb0c7b01d743fbc6116a902379c7238
  WETH -> 0x0001000003aa36a714fff9976782d46cc05630d1f6ebab18b2324d6b14
If the documented vectors do not reproduce, STOP and re-read ERC-7930. Do not
adjust the expected values to match your output.

## EAC delegation + ISOLATION PROOF (scripts/ens-isolation.ts)
Role constant for text writes: ROLE_SET_TEXT = 1 << 4 (confirm others in Step 0).
grantSetterRoles(setter, agent) where `setter` is calldata of
setText(<empty name>, "<key>", "") — name and value are ignored, the KEY is extracted.
grantRootRoles(1<<4, agent) grants ALL text keys (do not use this for the agent).

Phase A — naive shared resolver (deliberate misconfiguration, for the demo):
  deploy ONE resolver, point BOTH names at it, grant AGENT_A the setter role for
  key agent-endpoint[web]. Then AGENT_A writes that key on BETA's name.
  EXPECTED: the write SUCCEEDS. Capture the tx hash. This is the documented
  limitation: EAC roles are key-scoped, not name-scoped.
Phase B — isolated per-name resolvers (our shipped configuration):
  each name on its OWN resolver, AGENT_A granted the setter role only on ALPHA's
  resolver. Then AGENT_A attempts the same write on BETA's name.
  EXPECTED: revert EACUnauthorizedAccountRoles. Capture the revert reason.
Save both phases to evidence. Frame in README as "why per-account resolvers
matter", NOT as an ENS vulnerability.

## HARD RULES
R1 No guessed ABIs/signatures/role bits. Every one cited in DECISIONS.md.
R2 Setters take DNS-encoded bytes; ONLY the Consent struct uses namehash.
R3 Final config: separate resolver per name. Never shared.
R4 Registration != records. setAddress is mandatory or resolution returns null.
R5 Cache by labelhash; re-lookup resolver before each write batch.
R6 No fabricated endpoints or registry entries. Everything written must be real.
R7 All four ENSIPs are DRAFT: pin spec URL + retrieval date in specs.
R8 Amounts bigint. MockUSDC 6 decimals.
R9 Unit tests make NO network calls. Network lives in scripts/.
R10 Granular commits; data/ens-evidence.json with every tx hash + explorer link.

## MANDATORY UNIT TESTS
erc7930: both documented mainnet vectors byte-exact; Sepolia vectors; round-trip
  decode; native (addrLen 0) case; rejects wrong-length address.
dns: DNS-encoding differs from namehash; known name -> known namehash/labelhash.
keys: ENSIP-25 key with erc7930 registry + agentId; ENSIP-26 endpoint keys;
  ENSIP-28 accounts keys with base-10 chainId and lowercase address;
  ENSIP-31 concatenation has no separators and preserves order.
consent: sign -> recovered signer == agent address; tampered node/chainId/account/
  expiresAt -> different signer; domain name/version exact.

## ACCEPTANCE
npm test all green (TASK #0 tests included); npx tsc --noEmit clean.
scripts/ens-verify.ts proves via viem:
  getEnsAddress(alpha) == AGENT_A, getEnsAddress(beta) == AGENT_B
  every record above reads back with the value we wrote
  AgentRegistry.ownerOf(agentId) == OWNER for both
Isolation: Phase A succeeded, Phase B reverted with EACUnauthorizedAccountRoles.
data/ens-evidence.json committed with names, labelhashes, namehashes, resolver
addresses, registry address, agentIds, all tx hashes and explorer links.
Show full outputs. Do not claim success without them.
