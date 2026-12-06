import { hexToBytes } from "viem";
import { getSignature } from "@concordium/web-sdk";

import { normaliseHex } from "../src/ccd/config.js";
import {
  CIS8_PROOF_SCHEME,
  buildCis8CanonicalBytes,
  externalKeyForAgentA,
  signCanonicalBytes,
} from "../src/ccd/cis8.js";
import { sha256Hex } from "../src/ccd/card.js";
import {
  buildCis8RegisterExternalKey,
  buildSetAgentUri,
  buildSetAgentWallet,
  buildSetMetadata,
} from "../src/ccd/registry.js";
import { argValue, hasFlag, loadRuntime, readUtf8, submitBuiltPayload } from "./ccd-common.js";

async function ownedTokenId(runtime: ReturnType<typeof loadRuntime>): Promise<string> {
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
  const broadcast = hasFlag("--broadcast");
  const step = argValue("--step") ?? "plan";
  const tokenId = await ownedTokenId(runtime);
  console.log(`=== STEP F-J — FINALIZE (token_id ${tokenId}) ===`);
  console.log(`step: ${step}`);
  console.log(`broadcast: ${broadcast}`);

  if (step === "plan") {
    console.log(
      JSON.stringify(
        {
          next_steps: [
            "cis8: sign canonical bytes with AGENT_A and register the external key",
            "set-uri: pin ui/public/cards/v2.json hash with setAgentURI",
            "set-wallet: optional agent payment wallet proof",
            "metadata: optional on-chain metadata",
          ],
          note: "No transaction is sent without --step <name> --broadcast",
        },
        null,
        2,
      ),
    );
    return;
  }

  if (step === "cis8") {
    const publicKey = externalKeyForAgentA(runtime.agentPrivateKey);
    const canonical = await buildCis8CanonicalBytes(runtime.mcp, {
      concordiumAccount: runtime.account,
      externalPublicKeyHex: publicKey.public_key_hex,
    });
    const signature = await signCanonicalBytes(canonical.bytes_hex, runtime.agentPrivateKey);
    const payload = await buildCis8RegisterExternalKey(runtime.mcp, {
      sender: runtime.account,
      externalKey: publicKey,
      proof: { scheme: CIS8_PROOF_SCHEME, signature_hex: signature },
    });
    console.log(
      JSON.stringify(
        {
          canonical_byte_length: canonical.byte_length,
          canonical_sha256: sha256Hex(
            Buffer.from(canonical.bytes_hex, "hex"),
          ),
          signature_length_hex_chars: signature.length,
          external_key: publicKey,
        },
        null,
        2,
      ),
    );
    await submitBuiltPayload(runtime, payload, broadcast);
    return;
  }

  if (step === "set-uri") {
    const v2Path = argValue("--v2") ?? "ui/public/cards/v2.json";
    const v2 = readUtf8(v2Path);
    const v2Hash = sha256Hex(v2);
    const v2Uri = argValue("--uri") ?? "https://vektorg.github.io/verigate/cards/v2.json";
    console.log(`v2 file: ${v2Path}`);
    console.log(`v2 sha256: ${v2Hash}`);
    const payload = await buildSetAgentUri(runtime.mcp, {
      sender: runtime.account,
      tokenId,
      agent_uri: v2Uri,
      metadata_hash_hex: v2Hash,
    });
    await submitBuiltPayload(runtime, payload, broadcast);
    return;
  }

  if (step === "set-wallet") {
    const newWallet = argValue("--new-wallet") ?? runtime.account;
    if (newWallet !== runtime.account) {
      throw new Error(
        "this script can only prove the configured account; pass --new-wallet equal to CONCORDIUM_ACCOUNT",
      );
    }
    const deadlineUnixMs = Date.now() + 300_000;
    const canonical = await runtime.mcp.callBuildTool<{
      bytes_hex: string;
      byte_length: number;
    }>("set_agent_wallet_canonical_bytes", {
      network: runtime.network,
      token_id: tokenId,
      new_wallet: newWallet,
      deadline_unix_ms: deadlineUnixMs,
    });
    const message = hexToBytes(`0x${canonical.bytes_hex}`);
    const digest = message.buffer.slice(
      message.byteOffset,
      message.byteOffset + message.byteLength,
    ) as ArrayBuffer;
    const signature = await getSignature(digest, normaliseHex(runtime.signingKey));
    const payload = await buildSetAgentWallet(runtime.mcp, {
      sender: runtime.account,
      tokenId,
      newWallet,
      deadlineUnixMs,
      signatureHex: signature.toString("hex"),
    });
    await submitBuiltPayload(runtime, payload, broadcast);
    return;
  }

  if (step === "metadata") {
    const key = argValue("--key");
    const valueHex = argValue("--value-hex");
    if (!key || valueHex === undefined) {
      throw new Error("metadata step requires --key and --value-hex");
    }
    const payload = await buildSetMetadata(runtime.mcp, {
      sender: runtime.account,
      tokenId,
      key,
      valueHex,
    });
    await submitBuiltPayload(runtime, payload, broadcast);
    return;
  }

  throw new Error(`unknown --step ${step}; use plan|cis8|set-uri|set-wallet|metadata`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
