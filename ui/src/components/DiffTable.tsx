import type { DecodedPayload } from "../lib/captured";
import { isFieldHot } from "../lib/highlight";
import { useHighlight } from "./Highlight";

type Row = {
  field: string;
  key: string;
  before: string;
  after: string;
  changed: boolean;
};

function rowsOf(before: DecodedPayload, after: DecodedPayload): Row[] {
  const feeOf = (payload: DecodedPayload) =>
    payload.path.map((hop) => `${hop.fee}`).join(",") || "—";
  return [
    { field: "amountIn", key: "maxAmountIn", before: before.amountIn, after: after.amountIn },
    { field: "amountOutMin", key: "minAmountOut", before: before.amountOutMin, after: after.amountOutMin },
    { field: "recipient", key: "recipient", before: before.recipient, after: after.recipient },
    { field: "path fee", key: "feeTiers", before: feeOf(before), after: feeOf(after) },
    {
      field: "minHopPriceX36",
      key: "minAmountOut",
      before: before.minHopPriceX36.length === 0 ? "[]" : `[${before.minHopPriceX36[0]}…]`,
      after: after.minHopPriceX36.length === 0 ? "[]" : `[${after.minHopPriceX36[0]}…]`,
    },
    { field: "execute deadline", key: "deadline", before: before.deadline, after: after.deadline },
  ].map((row) => ({ ...row, changed: row.before !== row.after }));
}

export function DiffTable({
  before,
  after,
  animate = true,
}: {
  before: DecodedPayload;
  after: DecodedPayload;
  animate?: boolean;
}) {
  const rows = rowsOf(before, after);
  const { target, setTarget } = useHighlight();
  return (
    <div className="border-t border-line">
      <div className="grid grid-cols-[112px_minmax(0,1fr)_minmax(0,1fr)] gap-2 border-b border-line py-2 text-[12px] text-secondary">
        <span>Field</span>
        <span>Hardened</span>
        <span>Tampered</span>
      </div>
      {rows.map((row, index) => {
        const hot = isFieldHot(target, row.key);
        return (
          <div
            key={row.field}
            onMouseEnter={() => setTarget({ kind: "field", id: row.key })}
            onMouseLeave={() => setTarget(null)}
            className={`diff-row grid grid-cols-[112px_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 border-b border-line px-1 py-2 text-[11px] transition-colors last:border-b-0 ${
              hot ? "bg-accent/[0.09]" : row.changed ? "bg-accent/[0.04]" : ""
            }`}
            style={animate ? { animationDelay: `${index * 60}ms` } : undefined}
          >
            <span className={`min-w-0 ${row.changed ? "text-accent" : "text-secondary"}`}>{row.field}</span>
            <span className="min-w-0 truncate font-mono text-muted" title={row.before}>
              {row.before}
            </span>
            <span
              className={`min-w-0 truncate font-mono ${row.changed ? "text-primary" : "text-muted"}`}
              title={row.after}
            >
              {row.after}
            </span>
          </div>
        );
      })}
    </div>
  );
}
