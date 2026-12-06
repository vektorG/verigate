import { getAddress, type Abi, type Address } from "viem";
import { labelhash } from "viem/ens";
import {
  AGENT_CARD_URL,
  ARTIFACT_PATH,
  COMMITMENTS_PATH,
  EVIDENCE_PATH,
  ETH_REGISTRY,
  UNIVERSAL_RESOLVER_V2,
  agentAAccount,
  agentBAccount,
  agentRegistryAbi,
  loadJson,
  loadState,
  nodeOf,
  ownerAccount,
  publicClient,
  registryAbi,
  resolverRead,
  signForName,
  type Commitment,
} from "./ens-common.js";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`✓ ${message}`);
}

async function main(): Promise<void> {
  const state = loadState();
  const commitments = loadJson<Commitment[]>(COMMITMENTS_PATH, []);
  const artifact = loadJson<{ abi: Abi }>(ARTIFACT_PATH, { abi: [] });
  if (commitments.length !== 2) throw new Error("missing commitments");
  const registry = state.agentRegistry;
  if (!registry) throw new Error("missing AgentRegistry");
  const alphaId = BigInt(state.agentIds?.alpha ?? "");
  const betaId = BigInt(state.agentIds?.beta ?? "");
  const shared = state.sharedResolver;
  const resolverA = state.resolverA;
  const resolverB = state.resolverB;
  if (!shared || !resolverA || !resolverB) throw new Error("missing resolvers");

  console.log("MandateFleet TASK-01 ENS verification\n");
  console.log("AgentRegistry", registry);
  console.log("shared resolver", shared);
  console.log("resolver_A", resolverA);
  console.log("resolver_B", resolverB);

  assert(
    getAddress(resolverA) !== getAddress(resolverB),
    "per-name resolvers are distinct",
  );

  for (const item of commitments) {
    const name = `${item.label}.eth`;
    const labelHash = BigInt(labelhash(item.label));
    const owner = await publicClient.readContract({
      address: ETH_REGISTRY,
      abi: registryAbi,
      functionName: "getOwner",
      args: [labelHash],
    });
    const currentResolver = await publicClient.readContract({
      address: ETH_REGISTRY,
      abi: registryAbi,
      functionName: "getResolver",
      args: [item.label],
    });
    assert(
      getAddress(owner) === getAddress(ownerAccount.address),
      `${name} owned by OWNER`,
    );
    const expectedResolver =
      item.label === "mfleet-alpha" ? resolverA : resolverB;
    assert(
      getAddress(currentResolver) === getAddress(expectedResolver),
      `${name} points at its per-name resolver`,
    );

    const expectedAgent =
      item.label === "mfleet-alpha" ? agentAAccount.address : agentBAccount.address;
    const resolved = await publicClient.getEnsAddress({
      name,
      universalResolverAddress: UNIVERSAL_RESOLVER_V2,
    });
    assert(
      resolved !== null && getAddress(resolved) === getAddress(expectedAgent),
      `${name} resolves to ${expectedAgent}`,
    );

    for (const key of ["agent-context", "agent-endpoint[web]"]) {
      const value = await publicClient.getEnsText({
        name,
        key,
        universalResolverAddress: UNIVERSAL_RESOLVER_V2,
      });
      assert(value !== null && value.length > 0, `${name} ${key} reads back`);
      if (key === "agent-endpoint[web]") {
        assert(value === AGENT_CARD_URL, `${name} endpoint is the owner URL`);
      }
    }
    const agentId = item.label === "mfleet-alpha" ? alphaId : betaId;
    const registrationKey = `agent-registration[${(
      await import("../src/ens/erc7930.js")
    ).encodeInteroperableAddress({
      chainId: 11155111n,
      address: registry,
    })}][${agentId.toString()}]`;
    const registrationValue = await publicClient.getEnsText({
      name,
      key: registrationKey,
      universalResolverAddress: UNIVERSAL_RESOLVER_V2,
    });
    assert(
      registrationValue === "1",
      `${name} ENSIP-25 registration record reads back`,
    );
  }

  // Data records and address record through the resolver's own resolve().
  for (const [label, agent] of [
    ["mfleet-alpha", agentAAccount.address],
    ["mfleet-beta", agentBAccount.address],
  ] as const) {
    const name = `${label}.eth`;
    const resolver = label === "mfleet-alpha" ? resolverA : resolverB;
    const addr = await resolverRead(resolver, name, "addr", "");
    assert(
      getAddress(`0x${addr.slice(-40)}`) === getAddress(agent),
      `${name} address record is ${agent}`,
    );
    const accounts = await resolverRead(
      resolver,
      name,
      "data",
      "accounts[11155111]",
    );
    assert(
      accounts.toLowerCase().endsWith(agent.slice(2).toLowerCase()),
      `${name} accounts[11155111] lists the agent`,
    );
    const proof = await resolverRead(
      resolver,
      name,
      "data",
      `accounts[11155111][${agent.toLowerCase()}]`,
    );
    assert(proof.length > 2, `${name} ENSIP-28 proof record is non-empty`);
    const payment = await resolverRead(
      resolver,
      name,
      "data",
      "payment-preference",
    );
    assert(payment.length > 2, `${name} payment-preference reads back`);
  }

  // Consent still round-trips for the live nodes.
  for (const [label, agent] of [
    ["mfleet-alpha", agentAAccount],
    ["mfleet-beta", agentBAccount],
  ] as const) {
    const name = `${label}.eth`;
    const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 86400);
    const signature = await signForName({ name, agent, expiresAt });
    assert(signature.length === 132, `${name} consent signature is 65 bytes`);
    void nodeOf(name);
  }

  // AgentRegistry.
  for (const [id, agent] of [
    [alphaId, agentAAccount.address],
    [betaId, agentBAccount.address],
  ] as const) {
    const owner = await publicClient.readContract({
      address: registry,
      abi: agentRegistryAbi,
      functionName: "ownerOf",
      args: [id],
    });
    const storedAgent = await publicClient.readContract({
      address: registry,
      abi: agentRegistryAbi,
      functionName: "agentOf",
      args: [id],
    });
    const card = await publicClient.readContract({
      address: registry,
      abi: agentRegistryAbi,
      functionName: "agentCard",
      args: [id],
    });
    assert(
      getAddress(owner) === getAddress(ownerAccount.address),
      `AgentRegistry ${id.toString()} owned by OWNER`,
    );
    assert(
      getAddress(storedAgent) === getAddress(agent),
      `AgentRegistry ${id.toString()} maps to ${agent}`,
    );
    assert(card === AGENT_CARD_URL, `AgentRegistry ${id.toString()} card is real`);
  }

  // Isolation evidence.
  assert(
    state.phaseA?.writeTx.status === "success",
    "Phase A shared-resolver write succeeded",
  );
  const phaseAValue = await resolverRead(
    shared,
    "mfleet-beta.eth",
    "text",
    "agent-endpoint[web]",
  );
  assert(
    phaseAValue === state.phaseA?.value,
    "Phase A value is still readable on the shared resolver",
  );
  assert(
    state.phaseB?.revertTx.status === "reverted",
    "Phase B per-name write reverted on-chain",
  );
  assert(
    (state.phaseB?.revertError ?? "").includes("EACUnauthorizedAccountRoles"),
    "Phase B revert decoded as EACUnauthorizedAccountRoles",
  );
  assert(
    state.phaseB?.betaValue === AGENT_CARD_URL,
    "BETA still has the OWNER-written endpoint after the failed write",
  );

  console.log("\nEvidence file:", EVIDENCE_PATH);
  console.log("All ENS verification checks passed.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
