import type { DecodedPayload } from "./captured";

export type FieldDiff = {
  field: string;
  before: string;
  after: string;
};

function pathTokens(payload: DecodedPayload): string {
  return payload.path.map((hop) => `${hop.tokenIn}->${hop.tokenOut}`).join(", ");
}

function pathFees(payload: DecodedPayload): string {
  return payload.path.map((hop) => `${hop.fee}`).join(",") || "—";
}

function floorText(payload: DecodedPayload): string {
  return payload.minHopPriceX36.length === 0
    ? "[]"
    : `[${payload.minHopPriceX36.join(", ")}]`;
}

/** Every decoded field whose value differs between two payloads. */
export function diffDecoded(before: DecodedPayload, after: DecodedPayload): FieldDiff[] {
  const rows: FieldDiff[] = [
    { field: "amountIn", before: before.amountIn, after: after.amountIn },
    { field: "amountOutMin", before: before.amountOutMin, after: after.amountOutMin },
    { field: "recipient", before: before.recipient, after: after.recipient },
    { field: "path", before: pathTokens(before), after: pathTokens(after) },
    { field: "fee", before: pathFees(before), after: pathFees(after) },
    { field: "minHopPriceX36", before: floorText(before), after: floorText(after) },
    { field: "deadline", before: before.deadline, after: after.deadline },
    {
      field: "commands",
      before: before.commands.join(", "),
      after: after.commands.join(", "),
    },
  ];
  return rows.filter((row) => row.before !== row.after);
}
