import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  encodeFunctionData,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import {
  ADDRESS_THIS,
  CONTRACT_BALANCE,
  MSG_SENDER,
  checkCommands,
  parseUniversalRouterCall,
} from "../../src/uniswap/commands.js";
import {
  checkCalldataAgainstMandate,
  decodeCalldata,
} from "../../src/core/calldata.js";
import {
  UNIVERSAL_ROUTER_2_1_2,
  USDC,
  WETH,
} from "../../src/config.js";
import {
  NOW,
  RECIPIENT,
  agentAccount,
  buildTestIntent,
  buildTestMandate,
  floorFor,
} from "../helpers/fixtures.js";

const require = createRequire(import.meta.url);
const sdk = require("@uniswap/universal-router-sdk") as typeof import("@uniswap/universal-router-sdk");

const EXECUTE_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

const AGENT_A = agentAccount.address;
const DEADLINE = 1_900_000_000n;

function pathFor(tokenIn: Address, tokenOut: Address, fee = 3000): Hex {
  return `0x${tokenIn.slice(2)}${fee.toString(16).padStart(6, "0")}${tokenOut.slice(2)}` as Hex;
}

interface CommandSpec {
  type: number;
  params: readonly unknown[];
}

function buildCalldata(commands: readonly CommandSpec[]): Hex {
  const planner = new sdk.RoutePlanner();
  for (const command of commands) {
    planner.addCommand(
      command.type,
      command.params as unknown[],
      false,
      sdk.UniversalRouterVersion.V2_1_2,
    );
  }
  return encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [planner.commands as Hex, planner.inputs as Hex[], DEADLINE],
  });
}

const amountIn = 1_000_000n;
const amountOutMin = 21_048_779_659_215n;
const floors = [floorFor(amountIn, amountOutMin)];

function v3(recipient: Address, overrides: { amountIn?: bigint; fee?: number } = {}): CommandSpec {
  return {
    type: sdk.CommandType.V3_SWAP_EXACT_IN,
    params: [
      recipient,
      overrides.amountIn ?? amountIn,
      amountOutMin,
      pathFor(USDC as Address, WETH as Address, overrides.fee ?? 3000),
      true,
      floors,
    ],
  };
}

function sweep(recipient: Address): CommandSpec {
  return {
    type: sdk.CommandType.SWEEP,
    params: [WETH as Address, recipient, 0n],
  };
}

describe("UR commands", () => {
  it("decodes V3 + SWEEP and computes the effective final recipient", () => {
    const call = parseUniversalRouterCall(buildCalldata([v3(RECIPIENT), sweep(RECIPIENT)]));
    const verdict = checkCommands(call, RECIPIENT, UNIVERSAL_ROUTER_2_1_2 as Address, AGENT_A);
    expect(verdict.ok).toBe(true);
    if (verdict.ok) {
      expect(verdict.effectiveFinalRecipient.toLowerCase()).toBe(
        RECIPIENT.toLowerCase(),
      );
      expect(verdict.recipients.map((item) => item.command)).toEqual([
        "V3_SWAP_EXACT_IN",
        "SWEEP",
      ]);
    }
  });

  it("resolves MSG_SENDER to the transaction sender", () => {
    const call = parseUniversalRouterCall(buildCalldata([v3(MSG_SENDER)]));
    const verdict = checkCommands(call, RECIPIENT, UNIVERSAL_ROUTER_2_1_2 as Address, RECIPIENT);
    expect(verdict.ok).toBe(true);
    if (verdict.ok) {
      expect(verdict.effectiveFinalRecipient.toLowerCase()).toBe(
        RECIPIENT.toLowerCase(),
      );
    }
  });

  it("resolves ADDRESS_THIS to the router and allows a later sweep", () => {
    const call = parseUniversalRouterCall(
      buildCalldata([v3(ADDRESS_THIS), sweep(RECIPIENT)]),
    );
    const verdict = checkCommands(call, RECIPIENT, UNIVERSAL_ROUTER_2_1_2 as Address, AGENT_A);
    expect(verdict.ok).toBe(true);
  });

  it("rejects a final recipient different from the mandate", () => {
    const call = parseUniversalRouterCall(
      buildCalldata([v3(RECIPIENT), sweep(AGENT_A)]),
    );
    const verdict = checkCommands(call, RECIPIENT, UNIVERSAL_ROUTER_2_1_2 as Address, AGENT_A);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe("UNALLOWED_RECIPIENT");
  });

  it("rejects an unknown command with UNALLOWED_COMMAND", () => {
    const v2: CommandSpec = {
      type: sdk.CommandType.V2_SWAP_EXACT_IN,
      params: [
        RECIPIENT,
        amountIn,
        amountOutMin,
        [USDC, WETH],
        true,
        [],
      ],
    };
    const call = parseUniversalRouterCall(buildCalldata([v3(RECIPIENT), v2]));
    const verdict = checkCommands(call, RECIPIENT, UNIVERSAL_ROUTER_2_1_2 as Address, AGENT_A);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe("UNALLOWED_COMMAND");
  });

  it("rejects the CONTRACT_BALANCE amount sentinel", () => {
    const call = parseUniversalRouterCall(
      buildCalldata([v3(RECIPIENT, { amountIn: CONTRACT_BALANCE })]),
    );
    const verdict = checkCommands(call, RECIPIENT, UNIVERSAL_ROUTER_2_1_2 as Address, AGENT_A);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe("UNALLOWED_COMMAND");
  });

  it("accepts the fee-100 route allowed by PATCH #2b", () => {
    const decoded = decodeCalldata(buildCalldata([v3(RECIPIENT, { fee: 100 })]));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const result = checkCalldataAgainstMandate(
      decoded.data,
      buildTestMandate({
        tokenIn: USDC as Address,
        tokenOut: WETH as Address,
        maxAmountIn: 5_000_000n,
        minAmountOut: amountOutMin,
        recipient: RECIPIENT,
      }),
      buildTestIntent({
        tokenIn: USDC as Address,
        tokenOut: WETH as Address,
        amountIn,
        minAmountOut: amountOutMin,
        recipient: RECIPIENT,
        router: UNIVERSAL_ROUTER_2_1_2 as Address,
      }),
      NOW,
    );
    expect(result.ok).toBe(true);
  });

  it("rejects a non-allowlisted V3 fee tier via the mandate check", () => {
    const decoded = decodeCalldata(buildCalldata([v3(RECIPIENT, { fee: 500 })]));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const result = checkCalldataAgainstMandate(
      decoded.data,
      buildTestMandate({
        tokenIn: USDC as Address,
        tokenOut: WETH as Address,
        maxAmountIn: 5_000_000n,
        minAmountOut: amountOutMin,
        recipient: RECIPIENT,
      }),
      buildTestIntent({
        tokenIn: USDC as Address,
        tokenOut: WETH as Address,
        amountIn,
        minAmountOut: amountOutMin,
        recipient: RECIPIENT,
        router: UNIVERSAL_ROUTER_2_1_2 as Address,
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("UNALLOWED_FEE_TIER");
  });
});
