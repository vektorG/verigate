/**
 * Shared hover map across the verifier UI. Hovering a pipeline step lights up
 * the mandate fields it checks; hovering a field, trace row or diff row lights
 * up the step (and the other representations of that field).
 */

export type HighlightTarget =
  | { kind: "step"; id: string }
  | { kind: "field"; id: string }
  | null;

/** Which mandate fields each verifier step reads. */
export const STEP_FIELDS: Record<string, string[]> = {
  mandate: ["maxAmountIn", "minAmountOut", "recipient", "deadline"],
  policy: ["dailyCap", "spentToday", "feeTiers"],
  quote: ["minAmountOut", "tokenIn", "tokenOut"],
  envelope: ["deadline", "recipient", "maxAmountIn"],
  decode: ["tokenIn", "tokenOut", "feeTiers"],
  commands: ["tokenIn", "tokenOut", "recipient", "feeTiers"],
  calldata: ["maxAmountIn", "tokenIn", "tokenOut", "feeTiers", "deadline", "recipient"],
  slippage: ["maxAmountIn", "minAmountOut"],
};

export function fieldsForStep(step: string): string[] {
  return STEP_FIELDS[step] ?? [];
}

export function isStepHot(target: HighlightTarget, step: string): boolean {
  if (target === null) return false;
  if (target.kind === "step") return target.id === step;
  return fieldsForStep(step).includes(target.id);
}

export function isFieldHot(target: HighlightTarget, field: string): boolean {
  if (target === null) return false;
  if (target.kind === "field") return target.id === field;
  return fieldsForStep(target.id).includes(field);
}
