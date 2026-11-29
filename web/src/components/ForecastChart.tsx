import { useState } from "react";
import { forecastLayout, nearestIndex, polyline } from "../lib/chartGeom";
import { rupiah, rupiahShort, rupiahSigned, shortDate } from "../lib/format";
import type { Forecast } from "../lib/types";

const signedShort = (v: number) => (v < 0 ? "−" + rupiahShort(-v) : rupiahShort(v)); // formatting only

// "Kos −Rp900.000" / "Gaji +Rp5.000.000": the sign is a word for the direction, the amount is the server's
const eventText = (e: Forecast["points"][number]["events"][number]) =>
  `${e.description || (e.type === "income" ? "Pemasukan" : "Tagihan")} ${e.type === "income" ? "+" : "−"}${rupiah(e.amount)}`;

const W = 640;
const H = 250;
const PAD = 8;
const TOP = 26;
const CHART_H = 170;

/**
 * The saldo of every account: a solid line for the days that happened and a dashed one for the
 * forecast, which is labelled "perkiraan" (pages.md 6.5, 8.7). One scale for both. A dashed zero
 * line shows only when the line crosses 0; small rings mark the days with a bill or an income and
 * carry the events in their tooltip. Moving the pointer over the chart reads out one day. Every
 * number is the server's; the geometry in `lib/chartGeom.ts` only decides where to draw it.
 */
export function ForecastChart({ past, points }: { past: Forecast["past"]; points: Forecast["points"] }) {
  const [hover, setHover] = useState<number | null>(null);

  const dates = [...past.map((p) => p.date), ...points.map((p) => p.date)];
  const balances = [...past.map((p) => p.balance), ...points.map((p) => p.balance)];
  if (balances.length < 2) return null;

  const g = forecastLayout(
    past.map((p) => p.balance),
    points.map((p) => p.balance),
    W - 2 * PAD,
    CHART_H,
  );
  const lo = Math.min(...balances);
  const hi = Math.max(...balances);
  const todayIdx = Math.max(0, past.length - 1);
  const futureMid = (g.todayX + (W - 2 * PAD)) / 2;
  const pastMid = g.todayX / 2;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const inView = ((e.clientX - rect.left) / rect.width) * W; // pointer in viewBox units
    setHover(nearestIndex((inView - PAD) / (W - 2 * PAD), balances.length));
  }

  const events = hover !== null && hover > todayIdx ? points[hover - past.length]?.events ?? [] : [];

  return (
    <div className="fchart">
      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Perkiraan saldo: garis penuh untuk yang sudah terjadi, garis putus-putus untuk perkiraan"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {/* top right: the left side of this row holds the "tercatat" label */}
        <text x={W - PAD} y={12} textAnchor="end" className="chart-text" fill="var(--text-3)">{`Tertinggi ${signedShort(hi)}`}</text>
        <g transform={`translate(${PAD} ${TOP})`}>
          <line x1={0} x2={W - 2 * PAD} y1={CHART_H} y2={CHART_H} stroke="var(--border)" />
          {g.zeroY !== null && (
            <>
              <line x1={0} x2={W - 2 * PAD} y1={g.zeroY} y2={g.zeroY} stroke="var(--border-strong)" strokeDasharray="4 4" />
              <text x={W - 2 * PAD} y={g.zeroY - 4} textAnchor="end" className="chart-text" fill="var(--text-3)">Rp0</text>
            </>
          )}
          {/* today: where the line stops being a record and becomes a guess */}
          <line x1={g.todayX} x2={g.todayX} y1={0} y2={CHART_H} stroke="var(--border-strong)" />
          <polyline points={polyline(g.past)} fill="none" stroke="var(--series-expense)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          <polyline
            points={polyline(g.future)}
            fill="none"
            stroke="var(--series-expense)"
            strokeWidth={2.5}
            strokeDasharray="6 5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {points.map((p, i) => {
            if (p.events.length === 0) return null;
            const pt = g.all[past.length + i];
            const income = p.events.some((e) => e.type === "income");
            return (
              <circle
                key={p.date}
                cx={pt.x}
                cy={pt.y}
                r={4}
                fill="var(--surface)"
                stroke={income ? "var(--series-income)" : "var(--text-2)"}
                strokeWidth={2}
              >
                <title>{`${shortDate(p.date)}: ${p.events.map(eventText).join(", ")}`}</title>
              </circle>
            );
          })}
          {hover !== null && (
            <>
              <line x1={g.all[hover].x} x2={g.all[hover].x} y1={0} y2={CHART_H} stroke="var(--text-3)" strokeDasharray="2 3" />
              <circle cx={g.all[hover].x} cy={g.all[hover].y} r={4.5} fill="var(--text)" />
            </>
          )}
          <text x={pastMid} y={-12} textAnchor="middle" className="chart-text" fill="var(--text-3)">tercatat</text>
          <text x={futureMid} y={-12} textAnchor="middle" className="chart-text" fill="var(--text-2)">perkiraan</text>
        </g>
        <text x={PAD} y={H - 4} className="chart-text" fill="var(--text-3)">{shortDate(dates[0])}</text>
        <text x={PAD + g.todayX} y={H - 4} textAnchor="middle" className="chart-text" fill="var(--text-3)">hari ini</text>
        <text x={W - PAD} y={H - 4} textAnchor="end" className="chart-text" fill="var(--text-3)">{shortDate(dates[dates.length - 1])}</text>
        <text x={PAD} y={H - 20} className="chart-text" fill="var(--text-3)">{`Terendah ${signedShort(lo)}`}</text>
      </svg>
      <p className="fchart-read stat-caption" aria-live="polite">
        {hover === null
          ? "Arahkan penunjuk ke garis untuk melihat satu hari."
          : `${shortDate(dates[hover])}: ${rupiahSigned(balances[hover])}${hover > todayIdx ? " (perkiraan)" : ""}` +
            (events.length
              ? `. ${events.map(eventText).join(", ")}`
              : "")}
      </p>
    </div>
  );
}
