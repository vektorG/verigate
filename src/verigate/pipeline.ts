/**
 * VeriGate pre-sign pipeline.
 *
 * The Concordium identity gate is mandatory here: it runs before the inherited
 * MandateFleet calldata verifier, and no EVM signing callback can run unless
 * both stages pass. The pipeline reports the exact number of signing calls so
 * callers and tests can prove identity failures produce zero signatures.
 */

import type { Hex } from "viem";

import {
  verifyIdentityGate,
  type IdentityGateInput,
  type IdentityGateResult,
  type IdentityReadProvider,
  type IdentityVerdictCode,
} from "../ccd/gate.js";
import type { ReasonCode } from "../types.js";
import {
  verifyUniswapSwap,
  type UniswapVerifyResult,
  type VerifyUniswapOptions,
  type VerifyUniswapRequest,
} from "../uniswap/verify.js";

export interface VeriGatePipelineRequest {
  identity: IdentityGateInput;
  swap: VerifyUniswapRequest;
}

export interface VeriGatePipelineOptions extends VerifyUniswapOptions {
  /** Read-only Concordium provider. The gate always uses it. */
  identityProvider: IdentityReadProvider;
  /** Called only after identity and swap verification both pass. */
  signTransaction?: (request: VerifyUniswapRequest) => Promise<Hex>;
}

export type VeriGatePipelineResult =
  | {
      ok: true;
      code: "IDENTITY_VERIFIED";
      identity: IdentityGateResult;
      swap: UniswapVerifyResult & { ok: true };
      signingCalls: number;
      signature?: Hex;
    }
  | {
      ok: false;
      code: IdentityVerdictCode | ReasonCode;
      details: string;
      identity: IdentityGateResult;
      swap?: UniswapVerifyResult;
      signingCalls: 0;
    };

/**
 * Identity gate -> swap verifier -> signing callback. Fail closed at every
 * stage. A rejected identity short-circuits before swap verification and
 * before any signing call.
 */
export async function verifyVeriGatePipeline(
  request: VeriGatePipelineRequest,
  options: VeriGatePipelineOptions,
): Promise<VeriGatePipelineResult> {
  const identity = await verifyIdentityGate(request.identity, options.identityProvider);
  if (!identity.allowed) {
    return {
      ok: false,
      code: identity.code,
      details: identity.reasons.join("; "),
      identity,
      signingCalls: 0,
    };
  }

  const swap = await verifyUniswapSwap(request.swap, options);
  if (!swap.ok) {
    return {
      ok: false,
      code: swap.code,
      details: swap.details,
      identity,
      swap,
      signingCalls: 0,
    };
  }

  let signature: Hex | undefined;
  let signingCalls = 0;
  if (options.signTransaction) {
    signingCalls = 1;
    signature = await options.signTransaction(request.swap);
  }

  return {
    ok: true,
    code: "IDENTITY_VERIFIED",
    identity,
    swap,
    signingCalls,
    ...(signature !== undefined ? { signature } : {}),
  };
}

/** Short alias for callers that already know they are running VeriGate. */
export const runVeriGatePipeline = verifyVeriGatePipeline;
