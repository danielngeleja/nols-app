// Vector NoLSAF "N" mark, traced from /assets/NoLS2025-04.png (which carries
// heavy white padding, so it renders small).
type BrandMarkProps = {
  size?: number;
  /** A light runs along the mark while something loads; the mark itself never changes. */
  light?: "on" | "slow" | "off";
  className?: string;
};

export const BRAND_MARK_FRAME = "M 680 140 Q 640 51 480 51 L 240 51 Q 48 51 48 240 L 48 630 Q 48 820 240 820 L 520 820 Q 704 820 704 640 L 704 228";
// The tail runs into the frame's right side on purpose: the joined stroke is
// part of the mark's design, matching /assets/NoLS2025-04.png.
export const BRAND_MARK_LETTER = "M 271 612 L 271 240 Q 330 228 400 310 L 560 540 Q 620 612 704 600";
// The light's road: the frame up to where the tail joins it, then back along the letter.
const ROAD_FRAME = "M 680 140 Q 640 51 480 51 L 240 51 Q 48 51 48 240 L 48 630 Q 48 820 240 820 L 520 820 Q 704 820 704 640 L 704 600";
const ROAD_LETTER = "M 704 600 Q 620 612 560 540 L 400 310 Q 330 228 271 240 L 271 612";

export default function BrandMark({ size = 64, light, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={Math.round(size * 1.13)}
      viewBox="-10 0 770 870"
      fill="none"
      stroke="#02665e"
      aria-hidden
      className={className}
    >
      <path d={BRAND_MARK_FRAME} strokeWidth={86} />
      <path d={BRAND_MARK_LETTER} strokeWidth={84} />
      {light && (
        <g className="nls-run" data-net={light}>
          <path d={ROAD_FRAME} pathLength={1} />
          <path d={ROAD_LETTER} pathLength={1} />
        </g>
      )}
    </svg>
  );
}
