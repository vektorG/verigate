import {
  AccountAddress,
  BlockHash,
  CcdAmount,
  ContractAddress,
  Energy,
  Parameter,
  ReceiveName,
  SequenceNumber,
  TransactionExpiry,
  Transaction,
  TransactionHash,
  buildBasicAccountSigner,
  type AccountInfo,
} from "@concordium/web-sdk";
import {
  ChannelCredentials,
  ConcordiumGRPCNodeClient,
  credentials,
} from "@concordium/web-sdk/nodejs";

import { caipPrefixFromGenesis, normaliseHex } from "./config.js";

export interface GrpcEndpoint {
  host: string;
  port: number;
  tls: boolean;
}

export function parseGrpcEndpoint(endpoint: string): GrpcEndpoint {
  const withScheme = /^[a-z]+:\/\//i.test(endpoint) ? endpoint : `https://${endpoint}`;
  const url = new URL(withScheme);
  if (!url.hostname) throw new Error(`invalid gRPC endpoint: ${endpoint}`);
  const port = url.port ? Number(url.port) : 20000;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`invalid gRPC port in endpoint: ${endpoint}`);
  }
  return { host: url.hostname, port, tls: url.protocol !== "http:" };
}

export function createTestnetClient(endpoint: string): ConcordiumGRPCNodeClient {
  const parsed = parseGrpcEndpoint(endpoint);
  const channel: ChannelCredentials = parsed.tls
    ? credentials.createSsl()
    : credentials.createInsecure();
  return new ConcordiumGRPCNodeClient(parsed.host, parsed.port, channel);
}

export interface CredentialSummary {
  index: number;
  version: number;
  type: string;
  identityProviderIndex: number | null;
  threshold: number;
  keyCount: number;
}

export interface AccountSummary {
  address: string;
  balanceMicroCcd: bigint;
  balanceCcd: string;
  availableBalanceCcd: string;
  nonce: bigint;
  credentialThreshold: number;
  credentials: CredentialSummary[];
  hasTestnetIdCredential: boolean;
}

export async function readAccountSummary(
  client: ConcordiumGRPCNodeClient,
  accountAddress: string,
): Promise<AccountSummary> {
  const address = AccountAddress.fromBase58(accountAddress);
  const info: AccountInfo = await client.getAccountInfo(address);
  const nextNonce = await client.getNextAccountNonce(address);

  const credentials: CredentialSummary[] = Object.entries(info.accountCredentials).map(
    ([index, versioned]) => {
      const credential = versioned.value;
      const contents = credential.contents as {
        ipIdentity?: number;
        credentialPublicKeys?: { keys?: Record<string, unknown>; threshold?: number };
      };
      return {
        index: Number(index),
        version: versioned.v,
        type: credential.type,
        identityProviderIndex:
          credential.type === "normal" && typeof contents.ipIdentity === "number"
            ? contents.ipIdentity
            : null,
        threshold: contents.credentialPublicKeys?.threshold ?? 0,
        keyCount: Object.keys(contents.credentialPublicKeys?.keys ?? {}).length,
      };
    },
  );

  return {
    address: AccountAddress.toBase58(info.accountAddress),
    balanceMicroCcd: info.accountAmount.microCcdAmount,
    balanceCcd: CcdAmount.toCcd(info.accountAmount).toString(),
    availableBalanceCcd: CcdAmount.toCcd(info.accountAvailableBalance).toString(),
    nonce: nextNonce.nonce.value,
    credentialThreshold: info.accountThreshold,
    credentials,
    hasTestnetIdCredential: credentials.some(
      (credential) => credential.type === "normal" && credential.identityProviderIndex !== null,
    ),
  };
}

export async function readGenesisHash(client: ConcordiumGRPCNodeClient): Promise<string> {
  const consensus = await client.getConsensusStatus();
  return BlockHash.toHexString(consensus.genesisBlock);
}

export async function readGenesisAndCaipPrefix(
  client: ConcordiumGRPCNodeClient,
): Promise<{ genesisHash: string; caipPrefix: string; lastFinalizedHeight: bigint }> {
  const consensus = await client.getConsensusStatus();
  const genesisHash = BlockHash.toHexString(consensus.genesisBlock);
  return {
    genesisHash,
    caipPrefix: caipPrefixFromGenesis(genesisHash),
    lastFinalizedHeight: consensus.lastFinalizedBlockHeight,
  };
}

function feeMicroCcdFromEnergy(
  energy: Energy.Type,
  euroPerEnergy: { numerator: bigint; denominator: bigint },
  microCcdPerEuro: { numerator: bigint; denominator: bigint },
): bigint {
  const numerator = energy.value * euroPerEnergy.numerator * microCcdPerEuro.numerator;
  const denominator = euroPerEnergy.denominator * microCcdPerEuro.denominator;
  if (denominator === 0n) throw new Error("chain returned a zero exchange-rate denominator");
  return (numerator + denominator - 1n) / denominator;
}

export async function estimateFeeMicroCcd(
  client: ConcordiumGRPCNodeClient,
  energy: Energy.Type | bigint,
): Promise<bigint> {
  const params = await client.getBlockChainParameters();
  return feeMicroCcdFromEnergy(
    typeof energy === "bigint" ? Energy.create(energy) : energy,
    params.euroPerEnergy,
    params.microGTUPerEuro,
  );
}

export interface PreparedUpdateTransaction {
  transaction: Transaction.Finalized;
  serializedHex: string;
  transactionHashHex: string;
  totalEnergy: bigint;
  executionEnergy: bigint;
  expiresAtUnix: bigint;
  nonce: bigint;
}

export interface PrepareUpdateOptions {
  client: ConcordiumGRPCNodeClient;
  senderAccount: string;
  signingKeyHex: string;
  contract: ReturnType<typeof ContractAddress.create>;
  receiveName: string;
  parameterHex: string;
  /** Contract execution energy; the transaction base cost is added by the SDK. */
  executionEnergy: number | bigint;
  /** Transaction expiry in seconds from now. PATCH requirement: 300. */
  expirySeconds?: number;
}

export async function prepareUpdateTransaction(
  options: PrepareUpdateOptions,
): Promise<PreparedUpdateTransaction> {
  const sender = AccountAddress.fromBase58(options.senderAccount);
  const nonceResult = await options.client.getNextAccountNonce(sender);
  const expiresAtUnix = BigInt(Math.floor(Date.now() / 1000) + (options.expirySeconds ?? 300));
  const signingKey = normaliseHex(options.signingKeyHex);
  if (!/^[0-9a-f]{64}$/.test(signingKey)) {
    throw new Error("CONCORDIUM_SIGNING_KEY must be a 32-byte ed25519 private key in hex");
  }

  const builder = Transaction.updateContract(
    {
      amount: CcdAmount.zero(),
      address: options.contract,
      receiveName: ReceiveName.fromString(options.receiveName),
      message: Parameter.fromHexString(options.parameterHex),
    },
    Energy.create(options.executionEnergy),
  );

  const totalEnergy = Transaction.getEnergyCost(builder).value;
  const configured = builder
    .addMetadata({
      sender,
      nonce: SequenceNumber.create(nonceResult.nonce.value),
      expiry: TransactionExpiry.fromEpochSeconds(expiresAtUnix),
    })
    .addMultiSig(1)
    .build();

  const finalized = await Transaction.signAndFinalize(
    configured,
    buildBasicAccountSigner(signingKey),
  );
  const serialized = Transaction.serializeBlockItem(finalized);
  const hash = Transaction.getAccountTransactionHash(finalized);

  return {
    transaction: finalized,
    serializedHex: Buffer.from(serialized).toString("hex"),
    transactionHashHex: Buffer.from(hash).toString("hex"),
    totalEnergy,
    executionEnergy: BigInt(options.executionEnergy),
    expiresAtUnix,
    nonce: nonceResult.nonce.value,
  };
}

/** Submit exactly once. Never retries; callers must decide how to recover. */
export async function submitPreparedTransaction(
  client: ConcordiumGRPCNodeClient,
  prepared: PreparedUpdateTransaction,
): Promise<string> {
  const hash = await client.sendTransaction(prepared.transaction);
  return Buffer.from(hash.buffer).toString("hex");
}

/** Await finalisation. This polls the node; it does not re-submit. */
export async function awaitFinalization(
  client: ConcordiumGRPCNodeClient,
  transactionHashHex: string,
  timeoutMs = 180_000,
): Promise<unknown> {
  const normalised = transactionHashHex.replace(/^0x/i, "");
  if (!/^[0-9a-f]{64}$/.test(normalised)) {
    throw new Error("transaction hash must be 32 bytes of hex");
  }
  const hash = TransactionHash.fromHexString(normalised);
  // A just-submitted transaction can briefly be unknown to the node. Polling
  // again is safe: this function never re-submits anything.
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw lastError ?? new Error(`transaction ${normalised} did not finalise in time`);
    }
    try {
      return await client.waitForTransactionFinalization(hash, remaining);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!/transaction not found/i.test(message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(5_000, remaining)));
    }
  }
}
