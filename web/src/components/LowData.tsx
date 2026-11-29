import { Link } from "react-router-dom";

/**
 * Low-data state (pages.md 8.9): a block that needs more periods than exist shows a ghost of
 * its real shape, one sentence, and an action when there is one. Never an empty chart or a row
 * of zeros. The ghost is decoration only (fixed shapes, not data), so it is hidden from
 * screen readers; the sentence says everything.
 */
export function LowData({
  shape,
  children,
  action,
}: {
  shape: "bars" | "delta";
  children: string;
  action?: { label: string; to: string };
}) {
  return (
    <div className="lowdata">
      <svg className="lowdata-ghost" viewBox="0 0 320 120" aria-hidden="true">
        {shape === "bars" ? (
          // six months, a pair of bars each: the same rhythm as the real trend chart
          [0, 1, 2, 3, 4, 5].map((i) => (
            <g key={i}>
              <rect x={22 + i * 50} y={110 - [40, 64, 52, 80, 58, 72][i]} width={14} height={[40, 64, 52, 80, 58, 72][i]} rx={3} />
              <rect x={38 + i * 50} y={110 - [24, 36, 30, 44, 34, 40][i]} width={14} height={[24, 36, 30, 44, 34, 40][i]} rx={3} />
            </g>
          ))
        ) : (
          // two horizontal bars: this period against the one before
          <>
            <rect x={0} y={28} width={260} height={22} rx={6} />
            <rect x={0} y={68} width={190} height={22} rx={6} />
          </>
        )}
        <line x1={0} x2={320} y1={112} y2={112} />
      </svg>
      <p className="lowdata-text">{children}</p>
      {action && (
        <Link className="btn btn-sm" to={action.to}>
          {action.label}
        </Link>
      )}
    </div>
  );
}
