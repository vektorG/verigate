import { externalKeyForAgentA } from "../src/ccd/cis8.js";
import { buildCis8Revoke, buildRevoke } from "../src/ccd/registry.js";
import { argValue, hasFlag, loadRuntime, submitBuiltPayload } from "./ccd-common.js";

async function main(): Promise<void> {
  const runtime = loadRuntime();
  const broadcast = hasFlag("--broadcast");
  const tokenId = argValue("--token-id");
  if (!tokenId) throw new Error("pass --token-id");
  const reason = argValue("--reason") ?? null;

  console.log("=== REVOKE (dry run unless --broadcast) ===");
  console.log(`token_id: ${tokenId}`);
  console.log(`reason: ${reason ?? "(none)"}`);

  const revoke = await buildRevoke(runtime.mcp, {
    sender: runtime.account,
    tokenId,
    reason,
  });
  await submitBuiltPayload(runtime, revoke, broadcast);

  if (hasFlag("--cis8")) {
    const externalKey = externalKeyForAgentA(runtime.agentPrivateKey);
    const cis8 = await buildCis8Revoke(runtime.mcp, {
      sender: runtime.account,
      externalKey,
    });
    console.log("CIS-8 external-key revoke:");
    await submitBuiltPayload(runtime, cis8, broadcast);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
