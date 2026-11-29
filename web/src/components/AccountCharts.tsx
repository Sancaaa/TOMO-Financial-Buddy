import { Link } from "react-router-dom";
import { fractions, barHeights, linePoints, maxOf, polyline, stackLayout, type StackPart } from "../lib/chartGeom";
import { rupiah, rupiahShort } from "../lib/format";

// Charts of the account pages (M17, pages.md 3.5 and 4). Hand-drawn SVG and CSS, no library
// (D-17), colours only through the --chart-N tokens. Every number printed here arrived from the
// API; the helpers in lib/chartGeom.ts only scale marks against the largest value, so no amount
// is added up or divided in the browser (CLAUDE.md).

const slotColor = (slot: number | "other") => `var(--chart-${slot})`;
const signedShort = (v: number) => (v < 0 ? "−" + rupiahShort(-v) : rupiahShort(v)); // formatting only

export interface ShareRow {
  key: string | number;
  name: string;
  amount: number;
  /** the server's percentage; null when the API does not give one (the "Tanpa akun" row) */
  pct: number | null;
  slot: number | "other";
  /** where a tap goes (Riwayat, or the account page); rows that stand for no single thing have none */
  to?: string;
}

/**
 * Horizontal bars: name, amount and percent on one line, the bar under it. The bar is as long as
 * the amount is next to the largest row. A row with `to` is a link; the name and the numbers
 * are written, so no row depends on its colour.
 */
export function ShareBars({ rows }: { rows: ShareRow[] }) {
  const fr = fractions(rows.map((r) => r.amount));
  return (
    <ul className="sharebars">
      {rows.map((r, i) => {
        const inner = (
          <>
            <span className="sharebar-line">
              <span className="sharebar-name">{r.name}</span>
              <span className="sharebar-val tabular">
                {rupiah(r.amount)}
                {r.pct !== null && <span className="sharebar-pct"> · {r.pct}%</span>}
              </span>
            </span>
            <span className="sharebar-track" aria-hidden="true">
              <span className={`sharebar-fill chart-${r.slot}`} style={{ width: `${fr[i] * 100}%` }} />
            </span>
          </>
        );
        return (
          <li key={r.key}>
            {r.to ? (
              <Link className="sharebar" to={r.to}>
                {inner}
              </Link>
            ) : (
              <div className="sharebar">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export interface StackedPeriod {
  label: string;
  parts: (StackPart & { name: string })[];
}

/**
 * Spending per account over six periods: one bar per period, one segment per account in the
 * account's own colour. There is no total printed above a bar (that would be a sum made here);
 * each segment's tooltip has its account, period and amount, and the legend below names every
 * colour.
 */
export function StackedBars({
  periods,
  slots,
  legend,
}: {
  periods: StackedPeriod[];
  slots: Map<number, number>;
  legend: { id: number; name: string }[];
}) {
  const W = 320;
  const H = 180;
  const chartH = 140;
  const bars = stackLayout(periods, W, chartH);
  const names = new Map(periods.flatMap((p) => p.parts.map((x) => [x.key, x.name] as const)));
  return (
    <>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pengeluaran per akun, 6 periode">
        <line x1={0} x2={W} y1={chartH} y2={chartH} stroke="var(--border)" />
        {bars.map((b) => (
          <g key={b.label}>
            {b.segments.map((s) => (
              <rect key={s.key} x={b.x} y={s.y} width={b.width} height={s.h} fill={slotColor(slots.get(s.key) ?? 1)}>
                <title>{`${names.get(s.key) ?? "Akun"}, ${b.label}: ${rupiah(s.value)}`}</title>
              </rect>
            ))}
            <text x={b.x + b.width / 2} y={H - 8} textAnchor="middle" className="chart-text" fill="var(--text-3)">
              {b.label}
            </text>
          </g>
        ))}
      </svg>
      <div className="legend legend-row legend-wrap">
        {legend.map((a) => (
          <div className="li" key={a.id}>
            <span className={`sw chart-${slots.get(a.id) ?? 1}`} />
            <span className="nm">{a.name}</span>
          </div>
        ))}
      </div>
    </>
  );
}

/** A small saldo line for an account card: shape only, no axis (the number is next to it). */
export function Sparkline({ values, slot, label }: { values: number[]; slot: number; label: string }) {
  if (values.length < 2) return null;
  const { points } = linePoints(values, 120, 28);
  return (
    <svg className="sparkline" viewBox="-2 -3 124 34" width="120" height="34" role="img" aria-label={label}>
      <polyline points={polyline(points)} fill="none" stroke={slotColor(slot)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The saldo of one account over the period, one point per day. The lowest and highest saldo
 * are written at the left, the first and last day under the line. A dashed zero line shows when
 * the saldo crosses 0.
 */
export function LineChart({
  values,
  startLabel,
  endLabel,
  slot = 1,
}: {
  values: number[];
  startLabel: string;
  endLabel: string;
  slot?: number;
}) {
  const W = 320;
  const H = 150;
  const top = 16;
  const chartH = 100;
  const { points, zeroY } = linePoints(values, W - 8, chartH);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Saldo per hari">
      <text x={0} y={11} className="chart-text" fill="var(--text-3)">{`Tertinggi ${signedShort(hi)}`}</text>
      <g transform={`translate(4 ${top})`}>
        <line x1={0} x2={W - 8} y1={chartH} y2={chartH} stroke="var(--border)" />
        {zeroY !== null && <line x1={0} x2={W - 8} y1={zeroY} y2={zeroY} stroke="var(--border-strong)" strokeDasharray="4 4" />}
        <polyline points={polyline(points)} fill="none" stroke={slotColor(slot)} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {points.length > 0 && (
          <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r={3.5} fill={slotColor(slot)}>
            <title>{`${endLabel}: ${rupiah(values[values.length - 1])}`}</title>
          </circle>
        )}
      </g>
      <text x={0} y={H - 18} className="chart-text" fill="var(--text-3)">{`Terendah ${signedShort(lo)}`}</text>
      <text x={0} y={H - 4} className="chart-text" fill="var(--text-3)">{startLabel}</text>
      <text x={W} y={H - 4} textAnchor="end" className="chart-text" fill="var(--text-3)">{endLabel}</text>
    </svg>
  );
}

/**
 * Single-series bars for the pattern charts (per weekday, per day of the cycle, trend). `labels`
 * are the short names under the bars, `titles` the full ones for the tooltip; `labelEvery`
 * thins the labels when there are many bars. Spending is neutral, not red (pages.md 8.3).
 */
export function ValueBars({
  values,
  labels,
  titles,
  labelEvery = 1,
  ariaLabel,
}: {
  values: number[];
  labels: string[];
  titles: string[];
  labelEvery?: number;
  ariaLabel: string;
}) {
  const W = 320;
  const H = 150;
  const chartH = 104;
  const base = 18 + chartH;
  const heights = barHeights(values, chartH);
  const n = Math.max(1, values.length);
  const slot = W / n;
  const barW = Math.min(28, slot * 0.7);
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
      <text x={0} y={11} className="chart-text" fill="var(--text-3)">{rupiahShort(maxOf(values))}</text>
      <line x1={0} x2={W} y1={base} y2={base} stroke="var(--border)" />
      {values.map((v, i) => {
        const x = i * slot + slot / 2;
        return (
          <g key={i}>
            {v > 0 ? (
              <rect x={x - barW / 2} y={base - heights[i]} width={barW} height={heights[i]} rx={Math.min(3, barW / 2)} fill="var(--series-expense)">
                <title>{`${titles[i]}: ${rupiah(v)}`}</title>
              </rect>
            ) : (
              <rect x={x - barW / 2} y={base - 2} width={barW} height={2} fill="var(--surface-sunken)">
                <title>{`${titles[i]}: tidak ada pengeluaran`}</title>
              </rect>
            )}
            {i % labelEvery === 0 && (
              <text x={x} y={H - 6} textAnchor="middle" className="chart-text" fill="var(--text-3)">
                {labels[i]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
