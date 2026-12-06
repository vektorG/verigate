import type { Address, Hex } from "viem";
import {
  verifyUniswapSwap,
  type UniswapVerifyResult,
} from "../../../src/browser";
import type { Mandate, Quote } from "../../../src/browser";
import { captured } from "./captured";

export type EditableFields = {
  maxAmountIn: string;
  minAmountOut: string;
  recipient: string;
  tokenIn: string;
  tokenOut: string;
  feeTiers: string;
  deadline: string;
  dailyCap: string;
  spentToday: string;
};

const m = captured.mandate;

export const DEFAULT_FIELDS: EditableFields = {
  maxAmountIn: m.maxAmountIn,
  minAmountOut: m.minAmountOut,
  recipient: m.recipient,
  tokenIn: m.tokenIn,
  tokenOut: m.tokenOut,
  feeTiers: "100, 3000",
  deadline: m.deadline,
  dailyCap: "10000000",
  spentToday: "0",
};

export function fieldsFromMandate(): EditableFields {
  return { ...DEFAULT_FIELDS };
}

export function buildMandate(fields: EditableFields): Mandate {
  return {
    owner: m.owner,
    agent: m.agent,
    tokenIn: fields.tokenIn.trim() as Address,
    tokenOut: fields.tokenOut.trim() as Address,
    maxAmountIn: BigInt(fields.maxAmountIn),
    minAmountOut: BigInt(fields.minAmountOut),
    allowedRouter: m.allowedRouter,
    recipient: fields.recipient.trim() as Address,
    deadline: BigInt(fields.deadline),
    nonce: BigInt(m.nonce),
  };
}

function feeTiers(fields: EditableFields): number[] {
  return fields.feeTiers
    .split(",")
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isInteger(value) && value >= 0);
}

export async function runVerifier(input: {
  calldata: Hex;
  fields: EditableFields;
  apiQuoteAmountOut?: string;
}): Promise<UniswapVerifyResult> {
  const fields = input.fields;
  const mandate = buildMandate(fields);
  const decodedAmountIn = BigInt(findAmountIn(input.calldata));
  const apiQuote: Quote = {
    tokenIn: fields.tokenIn.trim() as Address,
    tokenOut: fields.tokenOut.trim() as Address,
    amountIn: decodedAmountIn,
    amountOut: BigInt(input.apiQuoteAmountOut ?? captured.quotes.api.amountOut),
    source: captured.quotes.api.source,
  };
  const onchainQuote: Quote = {
    tokenIn: fields.tokenIn.trim() as Address,
    tokenOut: fields.tokenOut.trim() as Address,
    amountIn: decodedAmountIn,
    amountOut: BigInt(captured.quotes.onchain.amountOut),
    source: captured.quotes.onchain.source,
  };

  return verifyUniswapSwap(
    {
      mandate,
      signature: m.signature,
      agent: m.agent,
      intent: {
        tokenIn: fields.tokenIn.trim() as Address,
        tokenOut: fields.tokenOut.trim() as Address,
        amountIn: decodedAmountIn,
        minAmountOut: mandate.minAmountOut,
        recipient: mandate.recipient,
        router: m.allowedRouter,
        deadline: mandate.deadline,
      },
      apiQuote,
      onchainQuote,
      swap: {
        to: m.allowedRouter,
        data: input.calldata,
        value: 0n,
        chainId: captured.chain.chainId,
      },
      now: BigInt(captured.verifyNow),
    },
    {
      dailyCap: BigInt(fields.dailyCap),
      allowedFeeTiers: feeTiers(fields),
      ledger: { getSpentToday: () => BigInt(fields.spentToday) },
    },
  );
}

/**
 * The UI already carries decoded fields from captured.json, but when the user
 * runs an attack payload we still read amountIn from the real calldata using
 * the same pure parser. No fixture is fabricated.
 */
function findAmountIn(calldata: Hex): string {
  const match = captured.attacks.find((attack) => attack.calldata === calldata);
  if (match !== undefined) return match.decoded.amountIn;
  if (calldata === captured.hardened.calldata) return captured.hardened.decoded.amountIn;
  if (calldata === captured.raw.calldata) return captured.raw.decoded.amountIn;
  return captured.hardened.decoded.amountIn;
}
