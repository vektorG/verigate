import type {
  Account,
  Address,
  Hex,
  PublicClient,
  TransactionReceipt,
  WalletClient,
} from "viem";

/**
 * Stage B execution helpers. Nothing in this module is called during Stage A.
 *
 * R10: the swap is always simulated with `eth_call` from AGENT_A before a
 * broadcast. A revert aborts execution and returns the raw revert data for
 * reporting; it is never retried. R11: broadcasts are never retried.
 */

export interface SwapTransaction {
  to: Address;
  data: Hex;
  value: bigint;
  chainId: number;
  gas?: bigint;
}

export interface SimulationResult {
  ok: boolean;
  returnData?: Hex;
  error?: string;
  revertData?: Hex;
}

function revertDataOf(error: unknown): Hex | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = (error as { data?: unknown }).data;
  if (typeof candidate === "string" && /^0x[0-9a-fA-F]*$/.test(candidate)) {
    return candidate as Hex;
  }
  const cause = (error as { cause?: unknown }).cause;
  return revertDataOf(cause);
}

/** `eth_call` simulation from the acting agent. Never broadcasts. */
export async function simulateSwap(
  client: Pick<PublicClient, "call">,
  transaction: SwapTransaction,
  account: Account,
): Promise<SimulationResult> {
  try {
    const result = await client.call({
      account,
      to: transaction.to,
      data: transaction.data,
      value: transaction.value,
    });
    return { ok: true, ...(result.data ? { returnData: result.data } : {}) };
  } catch (error) {
    const revertData = revertDataOf(error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      ...(revertData !== undefined ? { revertData } : {}),
    };
  }
}

export interface ExecuteResult {
  hash: Hex;
  receipt: TransactionReceipt;
}

/**
 * Broadcast a previously simulated swap and wait for the receipt.
 * The caller MUST have checked `simulateSwap(...).ok` first (R10) and must
 * only add the spend to the ledger after this resolves successfully (R12).
 */
export async function executeSwap(
  wallet: WalletClient,
  publicClient: Pick<PublicClient, "waitForTransactionReceipt">,
  transaction: SwapTransaction,
  account: Account,
): Promise<ExecuteResult> {
  // No retry: a broadcast is not idempotent (R11).
  const hash = await wallet.sendTransaction({
    account,
    chain: wallet.chain,
    to: transaction.to,
    data: transaction.data,
    value: transaction.value,
    ...(transaction.gas !== undefined ? { gas: transaction.gas } : {}),
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`swap reverted on-chain: ${hash}`);
  }
  return { hash, receipt };
}
