import { externalKeyForAgentA } from "../src/ccd/cis8.js";
import { argValue, loadRuntime } from "./ccd-common.js";

async function resolveTokenId(runtime: ReturnType<typeof loadRuntime>): Promise<string> {
  const explicit = argValue("--token-id");
  if (explicit) return explicit;
  const owned = await runtime.mcp.callReadTool<unknown>("agents_by_owner", {
    network: runtime.network,
    owner_account: runtime.account,
    limit: 500,
  });
  const agents = Array.isArray(owned) ? (owned as Array<{ token_id?: string | number }>) : [];
  if (agents.length !== 1 || agents[0]?.token_id === undefined) {
    throw new Error("pass --token-id (owned agent count is not exactly one)");
  }
  return String(agents[0].token_id);
}

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const tokenId = await resolveTokenId(runtime);
  const agent = await runtime.mcp.callReadTool<Record<string, unknown> | null>("agent_of", {
    network: runtime.network,
    token_id: tokenId,
  });
  console.log("=== STEP K — VERIFY (READ-ONLY) ===");
  console.log(`token_id: ${tokenId}`);
  console.log("agent_of:");
  console.log(JSON.stringify(agent, null, 2));

  const tokenAddress =
    typeof agent?.token_address === "string" ? agent.token_address : argValue("--token-address");
  if (tokenAddress) {
    console.log("\nverify_agent_card:");
    console.log(
      JSON.stringify(
        await runtime.mcp.callReadTool("verify_agent_card", {
          network: runtime.network,
          token_id: tokenId,
          fetch: true,
        }),
        null,
        2,
      ),
    );
    console.log("\nget_badge_json:");
    console.log(
      JSON.stringify(
        await runtime.mcp.callReadTool("get_badge_json", {
          network: runtime.network,
          token_address: tokenAddress,
        }),
        null,
        2,
      ),
    );
  } else {
    console.log("no token_address returned; skipping verify_agent_card/get_badge_json");
  }

  console.log("\nget_agent_wallet:");
  console.log(
    JSON.stringify(
      await runtime.mcp.callReadTool("get_agent_wallet", {
        network: runtime.network,
        token_id: tokenId,
      }),
      null,
      2,
    ),
  );

  const externalKey = externalKeyForAgentA(runtime.agentPrivateKey);
  console.log("\nowner_of_key (CIS-8):");
  console.log(
    JSON.stringify(
      await runtime.mcp.callReadTool("owner_of_key", {
        network: runtime.network,
        external_key: externalKey,
      }),
      null,
      2,
    ),
  );

  console.log("\nis_active:");
  console.log(
    JSON.stringify(
      await runtime.mcp.callReadTool("is_active", {
        network: runtime.network,
        token_id: tokenId,
      }),
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
