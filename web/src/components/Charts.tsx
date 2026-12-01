import { useState } from "react";
import { rupiah, rupiahShort } from "../lib/format";

export interface Slice {
  name: string;
  value: number;
  color: string;
  /** 1-8 = chart hue, "other" = the grey "Lainnya" slice; also picks the swatch class */
  slot: number | "other";
  /** optional server-computed percent shown beside the amount in the legend */
  pct?: number | null;
  /** true for the merged "Lainnya" slice: it is not one category, so it cannot drill down */
  rest?: boolean;
  /** for the merged slice: how many categories it holds (shown instead of an amount) */
  count?: number;
}

export function Donut({
  data,
  centerLabel,
  centerSub,
  centerDetail,
  size = 180,
  thickness = 28,
  ariaLabel = "Donut kategori",
  activeIndex = null,
  onHover,
  onSelect,
}: {
  data: Slice[];
  centerLabel?: string;
  centerSub?: string;
  centerDetail?: string;
  size?: number;
  thickness?: number;
  ariaLabel?: string;
  activeIndex?: number | null;
  onHover?: (index: number | null) => void;
  onSelect?: (index: number) => void;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness - 4) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  const innerR = r - thickness / 2 - 2;
  const outerR = r + thickness / 2 + 2;
  let acc = 0;
  const cuts: number[] = [];

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={ariaLabel}
      className="donut-svg"
      onMouseLeave={onHover ? () => onHover(null) : undefined}
    >
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--surface-sunken)" strokeWidth={thickness} />
      <g transform={`rotate(-90 ${cx} ${cx})`}>
        {total > 0 &&
          data.map((d, i) => {
            const len = (d.value / total) * c;
            if (data.length > 1) cuts.push((acc / c) * 2 * Math.PI);
            const active = activeIndex === i;
            const dimmed = activeIndex !== null && !active;
            const el = (
              <circle
                key={i}
                cx={cx}
                cy={cx}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={active ? thickness + 3 : thickness}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-acc}
                opacity={dimmed ? 0.35 : 1}
                style={{ cursor: onSelect ? "pointer" : undefined, transition: "opacity 140ms ease, stroke-width 140ms ease" }}
                onMouseEnter={onHover ? () => onHover(i) : undefined}
                onClick={onSelect ? () => onSelect(i) : undefined}
              >
                {/* fallback accessible title */}
                <title>{d.rest ? `${d.name}: ${d.count} kategori lain` : `${d.name}: ${rupiah(d.value)}`}</title>
              </circle>
            );
            acc += len;
            return el;
          })}
        {cuts.map((ang, i) => (
          <line
            key={`sep-${i}`}
            x1={cx + Math.cos(ang) * innerR}
            y1={cx + Math.sin(ang) * innerR}
            x2={cx + Math.cos(ang) * outerR}
            y2={cx + Math.sin(ang) * outerR}
            stroke="var(--surface)"
            strokeWidth={2}
            pointerEvents="none"
          />
        ))}
      </g>
      {centerLabel && (
        <g pointerEvents="none">
          {centerSub && (
            <text x={cx} y={cx - 17} textAnchor="middle" dominantBaseline="central" fill="var(--text-3)" className="donut-sub">
              {centerSub}
            </text>
          )}
          <text
            x={cx}
            y={centerSub || centerDetail ? cx : cx}
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--text)"
            className="donut-center"
          >
            {centerLabel}
          </text>
          {centerDetail && (
            <text x={cx} y={cx + 18} textAnchor="middle" dominantBaseline="central" fill="var(--text-2)" className="donut-sub">
              {centerDetail}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

/**
 * Donut with its slices written out beside it (pages.md 8.7): swatch, name and amount per row,
 * so no slice depends on colour alone. Hovering either a slice or a legend row highlights both
 * and updates the center readout with the hovered item's details.
 */
export function CategoryDonut({
  slices,
  total,
  size = 176,
  ariaLabel,
  onPick,
  onPickRest,
}: {
  slices: Slice[];
  total: number;
  size?: number;
  ariaLabel?: string;
  onPick: (name: string) => void;
  onPickRest?: () => void;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const active = hovered !== null ? slices[hovered] : null;
  const pickIndex = (i: number) => {
    const s = slices[i];
    if (!s) return;
    if (s.rest) onPickRest?.();
    else onPick(s.name);
  };

  const shortName = (n: string) => (n.length > 13 ? n.slice(0, 12) + "…" : n);
  const centerSub = active ? shortName(active.name) : "Total";
  const centerLabel = active
    ? active.rest
      ? `${active.count} lainnya`
      : rupiahShort(active.value)
    : rupiahShort(total);
  const centerDetail = active && !active.rest && active.pct != null ? `${active.pct}%` : undefined;

  return (
    <div className="donut-row">
      <Donut
        data={slices}
        centerSub={centerSub}
        centerLabel={centerLabel}
        centerDetail={centerDetail}
        size={size}
        ariaLabel={ariaLabel}
        activeIndex={hovered}
        onHover={setHovered}
        onSelect={pickIndex}
      />
      <div className="legend">
        {slices.map((s, i) => (
          <button
            type="button"
            className={"li" + (hovered === i ? " hovered" : "")}
            key={s.name}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => pickIndex(i)}
          >
            <span className={`sw chart-${s.slot}`} />
            <span className="nm">{s.name}</span>
            {s.rest ? (
              <span className="vl">{s.count} kategori lain</span>
            ) : (
              <span className="vl tabular">
                {rupiah(s.value)}
                {s.pct != null && <span className="legend-pct"> · {s.pct}%</span>}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface TrendBar {
  label: string;
  expense: number;
  income: number;
}

/**
 * Period bar chart: income and expense side by side per bucket with Y-axis numeric scale
 * (max / half / 0), crisp flat bars, and instant hover readout.
 * `tone="flow"` colours Masuk green and Keluar tomato red (used on per-account Analisis).
 */
export function Bars({
  data,
  onPick,
  ariaLabel = "Tren bulanan",
  tone = "neutral",
  wide = false,
  full = false,
}: {
  data: TrendBar[];
  onPick?: (index: number) => void;
  ariaLabel?: string;
  tone?: "neutral" | "flow";
  wide?: boolean;
  full?: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const W = full ? 880 : wide ? 640 : 380;
  const H = 196;
  const topPad = 20;
  const leftPad = 56;
  const chartH = 136;
  const base = topPad + chartH;
  const max = Math.max(1, ...data.map((d) => Math.max(d.expense, d.income)));
  const half = Math.round(max / 2);
  const n = Math.max(1, data.length);
  const slot = (W - leftPad) / n;
  const barW = Math.min(wide ? 26 : 18, slot * 0.34);
  const labelEvery = n > 12 ? Math.ceil(n / 7) : 1;
  const showBarVals = n <= 6;
  const active = hovered !== null ? data[hovered] : null;
  const inFill = tone === "flow" ? "var(--leaf-500)" : "var(--series-income)";
  const outFill = tone === "flow" ? "var(--tomato-500)" : "var(--series-expense)";

  return (
    <div className="chart-wrap">
      <div className="chart-readout tabular" aria-live="polite">
        {active && (
          <span>
            <strong>{active.label}</strong>
            {" · "}Masuk <span className="inc">{rupiah(active.income)}</span>
            {" · "}Keluar <span className={tone === "flow" ? "out" : undefined}>{rupiah(active.expense)}</span>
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
        <text x={leftPad - 8} y={topPad + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          {rupiahShort(max)}
        </text>
        <line x1={leftPad} x2={W} y1={topPad} y2={topPad} stroke="var(--border)" strokeDasharray="3 3" />

        <text x={leftPad - 8} y={topPad + chartH / 2 + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          {rupiahShort(half)}
        </text>
        <line x1={leftPad} x2={W} y1={topPad + chartH / 2} y2={topPad + chartH / 2} stroke="var(--border)" strokeDasharray="3 3" />

        <text x={leftPad - 8} y={base + 4} textAnchor="end" className="chart-axis" fill="var(--text-3)">
          0
        </text>
        <line x1={leftPad} x2={W} y1={base} y2={base} stroke="var(--border-strong)" />

        {data.map((d, i) => {
          const cx = leftPad + i * slot + slot / 2;
          const empty = d.expense === 0 && d.income === 0;
          const ih = d.income > 0 ? Math.max(2, (d.income / max) * chartH) : 0;
          const eh = d.expense > 0 ? Math.max(2, (d.expense / max) * chartH) : 0;
          const dimmed = hovered !== null && hovered !== i;
          const inX = cx - barW - 1;
          const outX = cx + 1;
          return (
            <g
              key={i}
              opacity={dimmed ? 0.35 : 1}
              onMouseEnter={() => setHovered(i)}
              onClick={onPick ? () => onPick(i) : undefined}
              style={{ cursor: onPick ? "pointer" : "default", transition: "opacity 140ms ease" }}
            >
              <rect x={leftPad + i * slot} y={topPad - 4} width={slot} height={chartH + 8} fill="transparent" />
              {empty ? (
                <rect x={cx - barW} y={base - 3} width={barW * 2 + 2} height={3} fill="var(--surface-sunken)">
                  <title>{`${d.label}: belum ada data`}</title>
                </rect>
              ) : (
                <>
                  {ih > 0 && (
                    <rect x={inX} y={base - ih} width={barW} height={ih} fill={inFill}>
                      <title>{`${d.label}, masuk ${rupiah(d.income)}`}</title>
                    </rect>
                  )}
                  {eh > 0 && (
                    <rect x={outX} y={base - eh} width={barW} height={eh} fill={outFill}>
                      <title>{`${d.label}, keluar ${rupiah(d.expense)}`}</title>
                    </rect>
                  )}
                  {showBarVals && (
                    <text
                      x={cx}
                      y={Math.max(11, base - Math.max(ih, eh) - 6)}
                      textAnchor="middle"
                      className="chart-bar-val"
                      fill="var(--text-2)"
                    >
                      {rupiahShort(Math.max(d.income, d.expense))}
                    </text>
                  )}
                </>
              )}
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 10} textAnchor="middle" className="chart-text" fill="var(--text-3)">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export interface BudgetCategoryRow {
  categoryId: number;
  name: string;
  spent: number;
  budget: number;
  pct: number;
  /** CSS var(--cat-*-fg) token from categoryTone() */
  color: string;
}

export interface BudgetTotalGauge {
  spent: number;
  budget: number;
  pct: number;
}

function gaugeColor(pct: number): string {
  if (pct >= 90) return "var(--tomato-500)";
  if (pct >= 50) return "var(--honey-500)";
  return "var(--leaf-500)";
}

/**
 * Budget vs Aktual overview on Beranda (D-59):
 *   - Left: semi-circle gauge for total budget (one colour at a time: <50% leaf, 50–89% honey,
 *     >=90% tomato) with % inside and RpX / RpY below.
 *   - Right: top budgeted category lines tinted with each category's own TOMO colour; shows
 *     percentage by default and reveals spent / budget amounts on hover or focus.
 */
export function BudgetOverviewChart({
  total,
  categories,
  onPickCategory,
  onPickTotal,
}: {
  total: BudgetTotalGauge | null;
  categories: BudgetCategoryRow[];
  onPickCategory: (name: string) => void;
  onPickTotal: () => void;
}) {
  const r = 70;
  const halfC = Math.PI * r;
  const fillLen = total ? (Math.min(Math.max(total.pct, 0), 100) / 100) * halfC : 0;

  return (
    <div className={"bva-layout" + (!total || categories.length === 0 ? " single" : "")}>
      {total && (
        <button
          type="button"
          className="bva-gauge-btn"
          onClick={onPickTotal}
          title={`Total budget: ${rupiah(total.spent)} / ${rupiah(total.budget)} (${total.pct}%)`}
        >
          <svg
            className="bva-gauge-svg"
            viewBox="0 0 184 108"
            role="img"
            aria-label={`Budget terpakai ${total.pct} persen, ${rupiah(total.spent)} dari ${rupiah(total.budget)}`}
          >
            <path
              d="M 22 92 A 70 70 0 0 1 162 92"
              fill="none"
              stroke="var(--surface-sunken)"
              strokeWidth={14}
              strokeLinecap="round"
            />
            {fillLen > 0 && (
              <path
                d="M 22 92 A 70 70 0 0 1 162 92"
                fill="none"
                stroke={gaugeColor(total.pct)}
                strokeWidth={14}
                strokeLinecap="round"
                strokeDasharray={`${fillLen} ${halfC}`}
              />
            )}
            <text
              x={92}
              y={84}
              textAnchor="middle"
              className={"bva-gauge-pct tabular" + (total.pct >= 90 ? " over" : "")}
            >
              {total.pct}%
            </text>
          </svg>
          <span className="bva-gauge-nums tabular">
            <strong>{rupiahShort(total.spent)}</strong>
            <span className="goal-pill-sep"> / </span>
            {rupiahShort(total.budget)}
          </span>
        </button>
      )}

      {categories.length > 0 && (
        <div className="bva-cats">
          {categories.map((c) => (
            <button
              key={c.categoryId}
              type="button"
              className="bva-cat"
              onClick={() => onPickCategory(c.name)}
              title={`${c.name}: ${rupiah(c.spent)} / ${rupiah(c.budget)} (${c.pct}%)`}
            >
              <span className="bva-cat-top">
                <span className="bva-cat-nm">{c.name}</span>
                <span className="bva-cat-pct tabular">{c.pct}%</span>
                <span className="bva-cat-amt tabular">
                  {rupiahShort(c.spent)} / {rupiahShort(c.budget)}
                </span>
              </span>
              <span className="bva-cat-track" aria-hidden="true">
                <span
                  className="bva-cat-fill"
                  style={{ width: `${Math.min(c.pct, 100)}%`, background: c.color }}
                />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
