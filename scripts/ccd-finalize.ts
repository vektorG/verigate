import { hexToBytes } from "viem";
import { getSignature } from "@concordium/web-sdk";

import { normaliseHex } from "../src/ccd/config.js";
import {
  CIS8_EXTERNAL_NAMESPACE,
  CIS8_KEY_TYPE,
  CIS8_PROOF_SCHEME,
  buildCis8CanonicalBytes,
  externalKeyForAgentA,
  signCanonicalBytes,
} from "../src/ccd/cis8.js";
import { fetchCardBytes, sha256Hex } from "../src/ccd/card.js";
import { awaitFinalization } from "../src/ccd/wallet.js";
import {
  buildCis8RegisterExternalKey,
  buildSetAgentUri,
  buildSetAgentWallet,
  buildSetExternalReference,
  buildSetMetadata,
} from "../src/ccd/registry.js";
import { argValue, hasFlag, loadRuntime, readUtf8, submitBuiltPayload } from "./ccd-common.js";
import { recordTransaction, updateTransaction } from "./ccd-evidence.js";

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
            "set-uri: pin ui/public/cards/v2.json hash with setAgentURI",
            "cis8: sign canonical bytes with AGENT_A and register the external key",
            "external-reference: attach the CIS-8 key to CIS-8004 (12801,0)",
            "set-wallet: Concordium-account payment wallet proof (not an EVM address)",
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
    if (
      publicKey.namespace !== CIS8_EXTERNAL_NAMESPACE ||
      publicKey.key_type !== CIS8_KEY_TYPE ||
      publicKey.public_key_hex.length !== 130 ||
      !publicKey.public_key_hex.startsWith("04")
    ) {
      throw new Error("AGENT_A external key is not the expected eip155/secp256k1-uncompressed key");
    }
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
          canonical_sha256: sha256Hex(Buffer.from(canonical.bytes_hex, "hex")),
          signature_length_hex_chars: signature.length,
          external_key: publicKey,
        },
        null,
        2,
      ),
    );
    const summary = await submitBuiltPayload(runtime, payload, broadcast);
    if (!broadcast) return;

    const txHash = summary.transaction_hash;
    if (!txHash) throw new Error("CIS-8 register submission returned no transaction hash");
    recordTransaction("cis8_register", {
      transaction_hash: txHash,
      external_key: publicKey,
      canonical_byte_length: canonical.byte_length,
      canonical_sha256: sha256Hex(Buffer.from(canonical.bytes_hex, "hex")),
      nonce: summary.nonce,
      expires_at_unix: summary.expires_at_unix,
      suggested_energy: summary.suggested_energy,
      estimated_fee_micro_ccd: summary.estimated_fee_micro_ccd,
      broadcast: true,
    });
    console.log(`CIS-8 registerExternalKey tx: ${txHash}`);
    updateTransaction("cis8_register", { finalization: summary.finalization });

    const registration = await runtime.mcp.callReadTool<unknown>("owner_of_key", {
      network: runtime.network,
      external_key: publicKey,
    });
    if (registration === null || !JSON.stringify(registration).includes(runtime.account)) {
      throw new Error(
        `owner_of_key did not resolve to ${runtime.account}: ${JSON.stringify(registration)}`,
      );
    }
    console.log("owner_of_key read-back: MATCH");
    return;
  }

  if (step === "external-reference") {
    const publicKey = externalKeyForAgentA(runtime.agentPrivateKey);
    const externalReference = {
      contract_address: { index: 12801, subindex: 0 },
      kind: "Cis8" as const,
      key: publicKey,
    };
    const payload = await buildSetExternalReference(runtime.mcp, {
      sender: runtime.account,
      tokenId,
      externalReference,
    });
    console.log(JSON.stringify({ external_reference: externalReference }, null, 2));
    const summary = await submitBuiltPayload(runtime, payload, broadcast);
    if (!broadcast) return;

    const txHash = summary.transaction_hash;
    if (!txHash) throw new Error("setExternalReference submission returned no transaction hash");
    recordTransaction("set_external_reference", {
      transaction_hash: txHash,
      external_reference: externalReference,
      nonce: summary.nonce,
      expires_at_unix: summary.expires_at_unix,
      suggested_energy: summary.suggested_energy,
      estimated_fee_micro_ccd: summary.estimated_fee_micro_ccd,
      broadcast: true,
    });
    console.log(`setExternalReference tx: ${txHash}`);
    updateTransaction("set_external_reference", { finalization: summary.finalization });

    const resolved = await runtime.mcp.callReadTool<Record<string, unknown> | null>(
      "agent_by_external_reference",
      { network: runtime.network, external_reference: externalReference },
    );
    if (String(resolved?.token_id) !== tokenId) {
      throw new Error(
        `agent_by_external_reference token_id ${String(resolved?.token_id)} != ${tokenId}`,
      );
    }
    console.log("agent_by_external_reference read-back: MATCH");
    return;
  }

  if (step === "set-uri") {
    const v2Path = argValue("--v2") ?? "ui/public/cards/v2.json";
    const v2 = readUtf8(v2Path);
    const v2Hash = sha256Hex(v2);
    const v2Uri = argValue("--uri") ?? "https://vektorg.github.io/verigate/cards/v2.json";
    console.log(`v2 file: ${v2Path}`);
    console.log(`v2 sha256: ${v2Hash}`);

    const served = await fetchCardBytes(v2Uri);
    if (served.status !== 200 || served.sha256 !== v2Hash) {
      throw new Error(
        `served v2 hash mismatch: HTTP ${served.status}, served ${served.sha256}, local ${v2Hash}`,
      );
    }
    console.log(`served v2: HTTP ${served.status}, bytes ${served.bytes.byteLength}, sha256 ${served.sha256}`);

    const resumeTx = argValue("--tx")?.replace(/^0x/i, "");
    let txHash: string;
    if (resumeTx) {
      if (!/^[0-9a-f]{64}$/.test(resumeTx)) {
        throw new Error("--tx must be a 32-byte transaction hash");
      }
      txHash = resumeTx;
      console.log(`idempotency: resuming submitted setAgentURI tx ${txHash}; no new transaction`);
    } else {
      const payload = await buildSetAgentUri(runtime.mcp, {
        sender: runtime.account,
        tokenId,
        agent_uri: v2Uri,
        metadata_hash_hex: v2Hash,
      });
      const summary = await submitBuiltPayload(runtime, payload, broadcast);
      if (!broadcast) return;

      const submitted = summary.transaction_hash;
      if (!submitted) throw new Error("setAgentURI submission returned no transaction hash");
      txHash = submitted;
      recordTransaction("set_agent_uri", {
        transaction_hash: txHash,
        agent_uri: v2Uri,
        metadata_hash_hex: v2Hash,
        nonce: summary.nonce,
        expires_at_unix: summary.expires_at_unix,
        suggested_energy: summary.suggested_energy,
        estimated_fee_micro_ccd: summary.estimated_fee_micro_ccd,
        broadcast: true,
      });
      console.log(`setAgentURI tx: ${txHash}`);
      updateTransaction("set_agent_uri", { finalization: summary.finalization });
    }

    if (resumeTx) {
      recordTransaction("set_agent_uri", {
        transaction_hash: txHash,
        agent_uri: v2Uri,
        metadata_hash_hex: v2Hash,
        resumed: true,
      });
      const finalization = await awaitFinalization(runtime.client, txHash);
      updateTransaction("set_agent_uri", {
        finalization: JSON.parse(
          JSON.stringify(finalization, (_key, entry) =>
            typeof entry === "bigint" ? entry.toString() : entry,
          ),
        ),
      });
    }

    const agent = await runtime.mcp.callReadTool<Record<string, unknown> | null>("agent_of", {
      network: runtime.network,
      token_id: tokenId,
    });
    if (agent?.agent_uri !== v2Uri) {
      throw new Error(`agent_of agent_uri ${String(agent?.agent_uri)} != ${v2Uri}`);
    }
    if (agent?.metadata_hash_hex !== v2Hash) {
      throw new Error(
        `agent_of metadata_hash_hex ${String(agent?.metadata_hash_hex)} != ${v2Hash}`,
      );
    }
    console.log("setAgentURI read-back: agent_uri and metadata_hash_hex MATCH v2");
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

  throw new Error(
    `unknown --step ${step}; use plan|set-uri|cis8|external-reference|set-wallet|metadata`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
