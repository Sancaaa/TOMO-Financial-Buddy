import { rupiah, rupiahShort } from "../lib/format";

export interface Slice {
  name: string;
  value: number;
  color: string;
  /** 1-5 = chart hue, "other" = the grey "Lainnya" slice; also picks the swatch class */
  slot: number | "other";
  /** true for the merged "Lainnya" slice: it is not one category, so it cannot drill down */
  rest?: boolean;
  /** for the merged slice: how many categories it holds (shown instead of an amount) */
  count?: number;
}

export function Donut({
  data,
  centerLabel,
  size = 180,
  thickness = 26,
}: {
  data: Slice[];
  centerLabel?: string;
  size?: number;
  thickness?: number;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  let acc = 0;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Donut kategori">
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--surface-sunken)" strokeWidth={thickness} />
      <g transform={`rotate(-90 ${cx} ${cx})`}>
        {total > 0 &&
          data.map((d, i) => {
            const len = (d.value / total) * c;
            const el = (
              <circle
                key={i}
                cx={cx}
                cy={cx}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-acc}
              >
                {/* a merged slice has no amount to show (it would be a sum made in the web) */}
                <title>{d.rest ? `${d.name}: ${d.count} kategori lain` : `${d.name}: ${rupiahShort(d.value)}`}</title>
              </circle>
            );
            acc += len;
            return el;
          })}
      </g>
      {centerLabel && (
        <text
          x={cx}
          y={cx}
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--text)"
          className="donut-center"
        >
          {centerLabel}
        </text>
      )}
    </svg>
  );
}

/**
 * Donut with its slices written out beside it (pages.md 8.7): swatch, name and amount per row,
 * so no slice depends on colour alone. A row is a button when `onPick` is given; the merged
 * "Lainnya" row asks `onPickRest` instead (it is not one category).
 */
export function CategoryDonut({
  slices,
  total,
  size = 150,
  onPick,
  onPickRest,
}: {
  slices: Slice[];
  total: number;
  size?: number;
  onPick: (name: string) => void;
  onPickRest?: () => void;
}) {
  return (
    <div className="donut-row">
      <Donut data={slices} centerLabel={rupiahShort(total)} size={size} />
      <div className="legend">
        {slices.map((s) => (
          <button
            type="button"
            className="li"
            key={s.name}
            onClick={() => (s.rest ? onPickRest?.() : onPick(s.name))}
          >
            <span className={`sw chart-${s.slot}`} />
            <span className="nm">{s.name}</span>
            {s.rest ? (
              <span className="vl">{s.count} kategori lain</span>
            ) : (
              <span className="vl tabular">{rupiah(s.value)}</span>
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
 * Six-month trend: spending and income side by side per month (DESIGN.md section 11). A month
 * with no data is a thin "ghost" bar so the axis never has a hole, and every month has its label.
 * Text is 12px at the width the card gives it.
 */
export function Bars({
  data,
  onPick,
  ariaLabel = "Tren bulanan",
}: {
  data: TrendBar[];
  onPick?: (index: number) => void;
  ariaLabel?: string;
}) {
  const W = 320;
  const H = 168;
  const pad = 28;
  const max = Math.max(1, ...data.map((d) => Math.max(d.expense, d.income)));
  const n = data.length;
  const slot = (W - pad) / Math.max(1, n);
  const barW = Math.min(14, slot / 3);
  const chartH = H - pad - 8;
  const base = 16 + chartH; // y of the baseline; the max label sits above
  const labelEvery = n > 12 ? Math.ceil(n / 7) : 1;

  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
      <text x={0} y={11} className="chart-text" fill="var(--text-3)">{rupiahShort(max)}</text>
      <line x1={0} x2={W} y1={16 + chartH / 2} y2={16 + chartH / 2} stroke="var(--border)" strokeDasharray="3 3" />
      <line x1={0} x2={W} y1={base} y2={base} stroke="var(--border)" />
      {data.map((d, i) => {
        const x = pad + i * slot + slot / 2;
        const empty = d.expense === 0 && d.income === 0;
        const eh = (d.expense / max) * chartH;
        const ih = (d.income / max) * chartH;
        return (
          <g
            key={i}
            onClick={onPick ? () => onPick(i) : undefined}
            style={onPick ? { cursor: "pointer" } : undefined}
          >
            {empty ? (
              <rect x={x - barW} y={base - 4} width={barW * 2 + 2} height={4} rx={2} fill="var(--surface-sunken)">
                <title>{`${d.label}: belum ada data`}</title>
              </rect>
            ) : (
              <>
                <rect x={x - barW - 1} y={base - eh} width={barW} height={eh} rx={3} fill="var(--series-expense)">
                  <title>{`${d.label}, keluar ${rupiahShort(d.expense)}`}</title>
                </rect>
                <rect x={x + 1} y={base - ih} width={barW} height={ih} rx={3} fill="var(--series-income)">
                  <title>{`${d.label}, masuk ${rupiahShort(d.income)}`}</title>
                </rect>
              </>
            )}
            {i % labelEvery === 0 && (
              <text x={x} y={H - 4} textAnchor="middle" className="chart-text" fill="var(--text-3)">
                {d.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
