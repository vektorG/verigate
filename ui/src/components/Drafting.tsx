const CORNERS = [
  "-left-[3px] -top-[3px]",
  "-right-[3px] -top-[3px]",
  "-bottom-[3px] -left-[3px]",
  "-bottom-[3px] -right-[3px]",
];

/**
 * 6px drafting squares on the four corners of a panel. Purely decorative
 * framing from the design language; no animation and no interaction.
 */
export function Corners() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {CORNERS.map((position) => (
        <span
          key={position}
          className={`absolute h-1.5 w-1.5 border border-white/[0.16] ${position}`}
        />
      ))}
    </span>
  );
}
