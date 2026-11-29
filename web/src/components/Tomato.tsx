// The supplied TOMO logo (web/public/brand). DESIGN.md section 9: never redraw it.
// The file has no faceless or alternative-expression variant, so callers only choose
// a size; context (animation, empty state, success moment) supplies the "expression".
const RATIO = 489 / 524; // width / height of logo-tomo.svg

export function Tomato({ size = 48, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/logo-tomo.svg"
      width={Math.round(size * RATIO)}
      height={size}
      className={className}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}
