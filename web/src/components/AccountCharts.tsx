import { useState } from "react";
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
  ariaLabel = "Tren 6 bulan per akun",
}: {
  periods: StackedPeriod[];
  slots: Map<number, number>;
  legend: { id: number; name: string }[];
  ariaLabel?: string;
}) {
  const [hovered, setHovered] = useState<{ periodIdx: number; accId: number } | null>(null);
  const [hoverAcc, setHoverAcc] = useState<number | null>(null);

  const W = 380;
  const H = 196;
  const topPad = 20;
  const leftPad = 56;
  const chartH = 136;
  const baseY = topPad + chartH;

  const periodTotals = periods.map((p) => p.parts.reduce((s, x) => s + x.value, 0));
  const maxVal = maxOf(periodTotals);
  const halfVal = Math.round(maxVal / 2);
  const bars = stackLayout(periods, W, chartH, leftPad);
  const names = new Map(periods.flatMap((p) => p.parts.map((x) => [x.key, x.name] as const)));

  const activeBar = hovered !== null ? bars[hovered.periodIdx] : null;
  const activeSeg = hovered !== null ? activeBar?.segments.find((s) => s.key === hovered.accId) : null;
  const activeSlot = hovered !== null ? (slots.get(hovered.accId) ?? 1) : null;

  return (
    <div className="chart-wrap">
      <div className="chart-readout tabular" aria-live="polite">
        {hovered && activeBar && activeSeg && activeSlot ? (
          <span className="chart-readout-item">
            <span className={`sw chart-${activeSlot}`} />
            <strong>{activeBar.label}</strong>
            {" · "}
            {names.get(activeSeg.key) ?? "Akun"}
            {" · "}
            <strong>{rupiah(activeSeg.value)}</strong>
          </span>
        ) : hoverAcc !== null ? (
          <span className="chart-readout-item">
            <span className={`sw chart-${slots.get(hoverAcc) ?? 1}`} />
            <span><strong>{names.get(hoverAcc) ?? "Akun"}</strong></span>
          </span>
        ) : null}
      </div>

      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHovered(null)}
      >
        {/* Y-axis numeric scale & subtle reference grid */}
        <text x={leftPad - 8} y={topPad + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          {rupiahShort(maxVal)}
        </text>
        <line x1={leftPad} x2={W} y1={topPad} y2={topPad} stroke="var(--border)" strokeDasharray="3 3" />

        <text x={leftPad - 8} y={topPad + chartH / 2 + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          {rupiahShort(halfVal)}
        </text>
        <line x1={leftPad} x2={W} y1={topPad + chartH / 2} y2={topPad + chartH / 2} stroke="var(--border)" strokeDasharray="3 3" />

        <text x={leftPad - 8} y={baseY + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          0
        </text>
        <line x1={leftPad} x2={W} y1={baseY} y2={baseY} stroke="var(--border-strong)" />

        {bars.map((b, pIdx) => {
          const total = periodTotals[pIdx] ?? 0;
          const topSeg = b.segments[b.segments.length - 1];
          const topY = topSeg ? topPad + topSeg.y : baseY;
          return (
            <g key={b.label}>
              {total > 0 && (
                <text
                  x={b.x + b.width / 2}
                  y={Math.max(11, topY - 6)}
                  textAnchor="middle"
                  className="chart-bar-val"
                  fill="var(--text-2)"
                >
                  {rupiahShort(total)}
                </text>
              )}
              {b.segments.map((s) => {
                const isFocus =
                  (hovered !== null && hovered.periodIdx === pIdx && hovered.accId === s.key) ||
                  (hoverAcc !== null && hoverAcc === s.key);
                const dimmed = (hovered !== null || hoverAcc !== null) && !isFocus;
                return (
                  <rect
                    key={s.key}
                    x={b.x}
                    y={topPad + s.y}
                    width={b.width}
                    height={s.h}
                    fill={slotColor(slots.get(s.key) ?? 1)}
                    opacity={dimmed ? 0.3 : 1}
                    style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                    onMouseEnter={() => setHovered({ periodIdx: pIdx, accId: s.key })}
                  >
                    <title>{`${names.get(s.key) ?? "Akun"}, ${b.label}: ${rupiah(s.value)}`}</title>
                  </rect>
                );
              })}
              {b.segments.slice(1).map((s) => (
                <line
                  key={`sep-${s.key}`}
                  x1={b.x}
                  x2={b.x + b.width}
                  y1={topPad + s.y + s.h}
                  y2={topPad + s.y + s.h}
                  stroke="var(--surface)"
                  strokeWidth={1.5}
                  pointerEvents="none"
                />
              ))}
              <text x={b.x + b.width / 2} y={H - 10} textAnchor="middle" className="chart-text" fill="var(--text-3)">
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="legend legend-row legend-wrap">
        {legend.map((a) => {
          const active = hovered?.accId === a.id || hoverAcc === a.id;
          return (
            <button
              type="button"
              className={"li legend-pill" + (active ? " hovered" : "")}
              key={a.id}
              onMouseEnter={() => setHoverAcc(a.id)}
              onMouseLeave={() => setHoverAcc(null)}
            >
              <span className={`sw chart-${slots.get(a.id) ?? 1}`} />
              <span className="nm">{a.name}</span>
            </button>
          );
        })}
      </div>
    </div>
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
  wide = false,
  ariaLabel,
}: {
  values: number[];
  labels: string[];
  titles: string[];
  labelEvery?: number;
  wide?: boolean;
  ariaLabel: string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const W = wide ? 860 : 380;
  const H = 190;
  const topPad = 18;
  const leftPad = 56;
  const chartH = 132;
  const base = topPad + chartH;
  const hasAny = values.some((v) => v > 0);
  const maxVal = hasAny ? maxOf(values) : 0;
  const halfVal = Math.round(maxVal / 2);
  const heights = barHeights(values, chartH);
  const n = Math.max(1, values.length);
  const slot = (W - leftPad) / n;
  const barW = Math.min(wide ? 32 : 24, slot * 0.56);

  return (
    <div className="chart-wrap">
      <div className="chart-readout tabular" aria-live="polite">
        {hovered !== null && (
          <span>
            <strong>{titles[hovered]}</strong> · {rupiah(values[hovered] ?? 0)}
          </span>
        )}
      </div>
      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHovered(null)}
      >
        {hasAny && (
          <text x={leftPad - 8} y={topPad + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
            {rupiahShort(maxVal)}
          </text>
        )}
        <line x1={leftPad} x2={W} y1={topPad} y2={topPad} stroke="var(--border)" strokeDasharray="3 3" />
        {hasAny && (
          <text x={leftPad - 8} y={topPad + chartH / 2 + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
            {rupiahShort(halfVal)}
          </text>
        )}
        <line x1={leftPad} x2={W} y1={topPad + chartH / 2} y2={topPad + chartH / 2} stroke="var(--border)" strokeDasharray="3 3" />
        <text x={leftPad - 8} y={base + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          0
        </text>
        <line x1={leftPad} x2={W} y1={base} y2={base} stroke="var(--border-strong)" />
        {values.map((v, i) => {
          const x = leftPad + i * slot + slot / 2;
          const dimmed = hovered !== null && hovered !== i;
          return (
            <g
              key={i}
              opacity={dimmed ? 0.35 : 1}
              onMouseEnter={() => setHovered(i)}
              style={{ transition: "opacity 140ms ease" }}
            >
              <rect x={leftPad + i * slot} y={topPad - 4} width={slot} height={chartH + 8} fill="transparent" />
              {v > 0 ? (
                <rect x={x - barW / 2} y={base - heights[i]} width={barW} height={heights[i]} fill="var(--series-expense)">
                  <title>{`${titles[i]}: ${rupiah(v)}`}</title>
                </rect>
              ) : (
                <rect x={x - barW / 2} y={base - 3} width={barW} height={3} fill="var(--surface-sunken)">
                  <title>{`${titles[i]}: tidak ada pengeluaran`}</title>
                </rect>
              )}
              {i % labelEvery === 0 && (
                <text x={x} y={H - 10} textAnchor="middle" className="chart-text" fill="var(--text-3)">
                  {labels[i]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
